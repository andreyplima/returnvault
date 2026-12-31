import {
  LABEL_FIELDS,
  brandKey,
  containsValue,
  knownBrand,
  normalizeDomain,
  normalizeLabel,
  textValue,
} from "../../../src/lib/registration-packet";
import type { JsonObject } from "../shared/ai-types";
import { loadReceiptImage, type ImageEvent } from "../shared/images";
import { UNTRUSTED, generateStructured, modelInfo, nullable, objectSchema } from "../shared/openai";
import { countUsage } from "../shared/usage";

/** Reads the brand, model and serial number from a photo of the product label. */
export async function readLabel(event: ImageEvent) {
  if (!event.arguments.imagePath) throw new Error("No product label image was provided.");
  const image = await loadReceiptImage(event);
  await countUsage(event.identity?.sub, "ai");

  const field = objectSchema({
    value: nullable("string"),
    confidence: { type: "number", description: "0 to 1" },
  });
  const result = await generateStructured(
    {
      name: "product_label",
      instructions:
        "Read the product sticker or nameplate. Return the brand, model number, serial number, and manufacture date exactly as printed, preserving letters, digits, hyphens, and leading zeros. Distinguish model and serial numbers; do not use UPC, EAN, IMEI, or barcode numbers as serial numbers unless labeled as serial. Return null with confidence 0 for every field that is absent or unreadable. Never guess or complete characters. Manufacture date: keep the printed precision." +
        UNTRUSTED,
      text: "Read this product label.",
      image,
      schema: objectSchema(Object.fromEntries(LABEL_FIELDS.map(([key]) => [key, field]))),
      maxOutputTokens: 700,
    },
    (data) => ({ fields: normalizeLabel(data) })
  );
  return { ...result.data, engine: result.engine, ...modelInfo(result) };
}

interface Product {
  itemName: string;
  category: string;
  store: string;
  notes: string;
  brand: string;
  modelNumber: string;
}

const supportingText = (p: Product) => [p.itemName, p.notes, p.brand, p.modelNumber].join(" ");

/** What the person saved wins. A suggested brand needs support in the text. */
function chooseBrand(product: Product, suggested: string): string {
  if (product.brand || !suggested) return product.brand;
  const known = knownBrand(product.itemName);
  if (known) return known.brand;
  if (containsValue(supportingText(product), suggested)) return suggested;
  // A store that sells its own brand, such as Apple.
  const storeBrand = knownBrand(product.store);
  return storeBrand && brandKey(storeBrand.brand) === brandKey(suggested) ? suggested : "";
}

function chooseModelNumber(product: Product, suggested: string): string {
  if (product.modelNumber || !suggested) return product.modelNumber;
  return containsValue(supportingText(product), suggested) ? suggested : "";
}

/** Works out the brand, product type and model number for the registration form. */
export async function prepareProduct(payload: JsonObject, sub?: string) {
  const product: Product = {
    itemName: textValue(payload.itemName),
    category: textValue(payload.category),
    store: textValue(payload.store),
    notes: textValue(payload.notes, 1000),
    brand: textValue(payload.brand),
    modelNumber: textValue(payload.modelNumber),
  };
  await countUsage(sub, "ai");
  const result = await generateStructured(
    {
      name: "prepare_registration",
      instructions:
        "Prepare product details for a manufacturer warranty registration. Identify the manufacturer/brand, a short specific product type (for example Wireless headphones), and the model number from the supplied receipt and label data. Prefer saved label values. Brand and model must be supported by the supplied text; return null if unknown. Do not treat a generic retailer as the manufacturer. officialDomain is the manufacturer's official website domain only when you are certain; otherwise null. Never invent identifiers." +
        UNTRUSTED,
      text: JSON.stringify(product),
      schema: objectSchema({
        brand: nullable("string"),
        productType: nullable("string"),
        modelNumber: nullable("string"),
        officialDomain: nullable("string"),
      }),
      maxOutputTokens: 600,
    },
    (data) => {
      const brand = chooseBrand(product, textValue(data.brand, 100));
      return {
        brand,
        productType: textValue(data.productType, 100) || product.category,
        modelNumber: chooseModelNumber(product, textValue(data.modelNumber, 160)),
        officialDomain: knownBrand(brand)?.domain || normalizeDomain(data.officialDomain),
      };
    }
  );
  return { ...result.data, ...modelInfo(result) };
}
