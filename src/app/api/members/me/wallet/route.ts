import { getSession } from "@/lib/server/session";
import { walletConfigured, pkpassResponse } from "@/lib/server/wallet/pkpass";
import { memberCardPass } from "@/lib/server/wallet/passes";

/** Carte membre de la membre connectée au format Apple Wallet (.pkpass). */
export async function GET() {
  const session = await getSession();
  if (session?.role !== "member") return new Response("Connectez-vous pour ajouter votre carte.", { status: 401 });
  if (!walletConfigured()) return new Response("Apple Wallet n'est pas encore disponible.", { status: 503 });
  const pass = await memberCardPass(session.memberNumber);
  if (!pass) return new Response("Votre carte sera disponible dès la validation de votre adhésion.", { status: 404 });
  return pkpassResponse(pass.bytes, pass.filename);
}
