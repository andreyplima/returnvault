import { ReturnVaultApp } from "@/components/ReturnVaultApp";
import { todayIso } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return <ReturnVaultApp initialReferenceDate={todayIso()} />;
}
