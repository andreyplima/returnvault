export interface RetailerPolicy {
  canonicalName: string;
  aliases: string[];
  defaultReturnDays: number;
  electronicsReturnDays?: number;
  policyReason: string;
  defaultWarrantyMonths?: number;
}

export const RETAILER_POLICIES: RetailerPolicy[] = [
  {
    canonicalName: "Apple Store",
    aliases: ["apple", "apple store", "apple.com"],
    defaultReturnDays: 14,
    electronicsReturnDays: 14,
    policyReason: "Apple standard 14-day return window from delivery or pickup.",
    defaultWarrantyMonths: 12,
  },
  {
    canonicalName: "Best Buy",
    aliases: ["best buy", "bestbuy", "bestbuy.com"],
    defaultReturnDays: 15,
    electronicsReturnDays: 15,
    policyReason: "Best Buy standard 15-day return window for non-Plus members.",
    defaultWarrantyMonths: 12,
  },
  {
    canonicalName: "Amazon",
    aliases: ["amazon", "amazon.com", "amazon prime"],
    defaultReturnDays: 30,
    electronicsReturnDays: 30,
    policyReason: "Amazon standard 30-day return window from delivery.",
  },
  {
    canonicalName: "Target",
    aliases: ["target", "target.com"],
    defaultReturnDays: 90,
    electronicsReturnDays: 30,
    policyReason:
      "Target 90-day standard return window (30 days on electronics & entertainment).",
  },
  {
    canonicalName: "Costco Wholesale",
    aliases: ["costco", "costco wholesale", "costco.com"],
    defaultReturnDays: 90,
    electronicsReturnDays: 90,
    policyReason:
      "Costco 90-day electronics return window and extended 2-year tech warranty.",
    defaultWarrantyMonths: 24,
  },
  {
    canonicalName: "Home Depot",
    aliases: ["home depot", "the home depot", "homedepot.com"],
    defaultReturnDays: 90,
    electronicsReturnDays: 30,
    policyReason: "Home Depot 90-day standard return window (30 days on appliances).",
  },
  {
    canonicalName: "REI Co-op",
    aliases: ["rei", "rei co-op", "rei.com"],
    defaultReturnDays: 365,
    electronicsReturnDays: 90,
    policyReason: "REI Co-op 1-year satisfaction return policy (90 days outdoor electronics).",
  },
  {
    canonicalName: "Walmart",
    aliases: ["walmart", "walmart.com"],
    defaultReturnDays: 90,
    electronicsReturnDays: 30,
    policyReason: "Walmart 90-day standard return window (30 days on electronics).",
  },
  {
    canonicalName: "IKEA",
    aliases: ["ikea", "ikea.com"],
    defaultReturnDays: 180,
    policyReason: "IKEA 180-day opened / 365-day unopened return policy.",
  },
  {
    canonicalName: "Nike",
    aliases: ["nike", "nike.com"],
    defaultReturnDays: 60,
    policyReason: "Nike 60-day member return window.",
  },
];

/** True when `phrase` appears as whole words, so "rei" never matches "Freight". */
export function containsPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(text);
}

export function matchRetailerPolicy(text: string): RetailerPolicy | null {
  for (const policy of RETAILER_POLICIES) {
    if (policy.aliases.some((alias) => containsPhrase(text, alias))) {
      return policy;
    }
  }
  return null;
}

export function inferCategoryAndWarranty(
  itemName: string,
  storeName: string
): {
  category: string;
  warrantyMonths: number;
  warrantyReason: string;
} {
  const lower = itemName.toLowerCase();
  const isCostco = containsPhrase(storeName, "costco");

  if (
    /\b(drills?|(?:chain|jig|table|miter|circular|band)?saws?|drivers?|screwdrivers?|dewalt|milwaukee|makita|ryobi|wrench(?:es)?|(?:power )?tools?|toolset)\b/.test(
      lower
    )
  ) {
    return {
      category: "Tools",
      warrantyMonths: 36,
      warrantyReason: "Typical 3-year power tool manufacturer warranty.",
    };
  }

  if (
    /\b(espresso|coffee ?(?:maker|machine|grinder)|vacuum|dyson|breville|kitchenaid|blender|air ?fryer|microwave|(?:dish)?washer|appliances?|mixer)\b/.test(
      lower
    )
  ) {
    return {
      category: "Home",
      warrantyMonths: 24,
      warrantyReason: "Standard 2-year small appliance limited warranty.",
    };
  }

  if (
    /\b(headphones?|headsets?|earbuds?|earphones?|airpods?|speakers?|soundbar|sony wh|bose|microphone|audio)\b/.test(
      lower
    )
  ) {
    return {
      category: "Audio",
      warrantyMonths: 12,
      warrantyReason: "Standard 1-year personal audio manufacturer warranty.",
    };
  }

  if (
    /\b(monitors?|laptop|macbook|(?:smart)?watch|ipad|iphone|(?:smart)?phone|tv|television|camera|tablet|power ?bank|charg(?:er|ing)|usb|ssd|router|keyboard|mouse|gpu)\b/.test(
      lower
    )
  ) {
    return {
      category: "Electronics",
      warrantyMonths: isCostco ? 24 : 12,
      warrantyReason: isCostco
        ? "Costco 2nd-year extended electronics warranty."
        : "Standard 1-year consumer electronics manufacturer warranty.",
    };
  }

  if (/\b(jackets?|coats?|shoes?|boots?|sneakers?|(?:t-?)?shirts?|pants|hoodies?|backpacks?|tents?)\b/.test(lower)) {
    return {
      category: "Apparel",
      warrantyMonths: lower.includes("patagonia") || lower.includes("jacket") ? 12 : 0,
      warrantyReason:
        lower.includes("patagonia")
          ? "Brand ironclad repair / defect coverage."
          : "Apparel typically carries no fixed hardware warranty.",
    };
  }

  return {
    category: "General",
    warrantyMonths: 12,
    warrantyReason: "Default 1-year consumer product warranty estimate (editable).",
  };
}

const MAX_PRINTED_RETURN_DAYS = 730;

/**
 * Finds a return window written on the receipt or order email. Returns null
 * when none is written, or when two different windows appear, because then a
 * person has to choose.
 */
export function findPrintedReturnDays(text: string): number | null {
  const found = new Set<number>();
  // Policies often wrap onto a second line, so sentences are what matter.
  for (const sentence of text.replace(/\s+/g, " ").split(/(?<=[a-z)])[.;!]\s|\.\s*$/i)) {
    // "Refunds are processed in 5 days" is about timing, not the window.
    const cleaned = sentence
      .replace(/\b\d{1,3}[\s-]*days?\b[^.;]{0,20}?\b(?:warranty|guarantee)\b/gi, " ")
      .replace(
        /\b(?:refunds?|credits?|process\w*|issued)\b[^.;]{0,40}?\b\d{1,3}(?:\s*(?:-|to)\s*\d{1,3})?[\s-]*(?:business\s+)?days?\b/gi,
        " "
      )
      .replace(
        /\b(?:ship\w*|deliver\w*|arriv\w*|warranty|guarantee)\b(?:(?!\breturn)[^.;]){0,40}?\b\d{1,3}(?:\s*(?:-|to)\s*\d{1,3})?[\s-]*(?:business\s+)?days?\b/gi,
        " "
      );
    const patterns = [
      /\breturn(?:s|ed|able)?\b[^.;$]{0,45}?\b(\d{1,3})[\s-]*days?\b/gi,
      /\b(\d{1,3})[\s-]*days?\b[^.;$]{0,20}?\breturns?\b/gi,
    ];
    for (const pattern of patterns) {
      for (const match of cleaned.matchAll(pattern)) {
        const days = Number(match[1]);
        if (days >= 1 && days <= MAX_PRINTED_RETURN_DAYS) found.add(days);
      }
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/** A window written on the receipt always wins over an estimate. */
export function chooseReturnWindow(
  printedDays: number | null,
  storeName: string,
  categories: string[]
): { days: number; reason: string } {
  if (
    printedDays !== null &&
    Number.isInteger(printedDays) &&
    printedDays >= 1 &&
    printedDays <= MAX_PRINTED_RETURN_DAYS
  ) {
    return {
      days: printedDays,
      reason: `Your receipt states a ${printedDays}-day return window. Check it for exceptions.`,
    };
  }
  const estimate = suggestReturnWindow(storeName, categories);
  return { days: estimate.days, reason: "Estimate: " + estimate.reason };
}

export function suggestReturnWindow(
  storeName: string,
  categories: string[]
): { days: number; reason: string } {
  const policy = matchRetailerPolicy(storeName);
  const hasElectronics = categories.some(
    (c) => c === "Electronics" || c === "Audio"
  );

  if (policy) {
    const days =
      hasElectronics && policy.electronicsReturnDays
        ? policy.electronicsReturnDays
        : policy.defaultReturnDays;
    return { days, reason: policy.policyReason };
  }

  return {
    days: 30,
    reason: "Standard 30-day retail return window estimate (editable).",
  };
}
