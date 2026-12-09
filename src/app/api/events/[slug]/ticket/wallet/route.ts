import { getSession } from "@/lib/server/session";
import { listRegistrations } from "@/lib/server/store";
import { ticketValid } from "@/lib/server/tickets";
import { walletConfigured, pkpassResponse } from "@/lib/server/wallet/pkpass";
import { ticketPass } from "@/lib/server/wallet/passes";

/** Billet de la membre connectée pour cet événement, au format Apple Wallet (.pkpass). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await getSession();
  if (session?.role !== "member") return new Response("Connectez-vous pour ajouter votre billet.", { status: 401 });
  if (!walletConfigured()) return new Response("Apple Wallet n'est pas encore disponible.", { status: 503 });
  const mine = (await listRegistrations(slug)).find((r) => r.memberNumber === session.memberNumber && ticketValid(r));
  if (!mine) return new Response("Aucun billet pour cet événement.", { status: 404 });
  const pass = await ticketPass(mine.id);
  if (!pass) return new Response("Billet indisponible.", { status: 404 });
  return pkpassResponse(pass.bytes, pass.filename);
}
