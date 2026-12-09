import { parisDateTime } from "@/lib/seo";
import { membershipsOf, membershipState } from "@/lib/server/business";
import { getEventAdmin } from "@/lib/server/events";
import { siteOrigin } from "@/lib/server/http";
import { getMemberByNumber, getRegistration } from "@/lib/server/store";
import { ensureTicketCode, eventStartMs, ticketValid } from "@/lib/server/tickets";
import { SITE_URL } from "@/lib/site-url";
import { buildPkpass } from "./pkpass";

/** Couleurs du site : fond nuit, texte blanc, intitulés rouge PSG. */
const COLORS = { backgroundColor: "rgb(3, 9, 25)", foregroundColor: "rgb(255, 255, 255)", labelColor: "rgb(240, 22, 52)" };

const longDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const isoParis = (date: string, time?: string) => new Date(parisDateTime(date, time)).toISOString();

/** Carte membre : QR code de vérification (le même que sur la carte du site et l'attestation). Null si non disponible. */
export async function memberCardPass(memberNumber: string) {
  const member = await getMemberByNumber(memberNumber);
  if (!member || member.accountType === "client") return null;
  if ((await membershipState(member.id)) !== "active") return null;
  const [ms] = await membershipsOf(member.id);
  const origin = await siteOrigin().catch(() => SITE_URL);
  const endsAt = ms?.endsAt ?? member.validUntil;
  const verifyUrl = `${origin}/verification/${member.token}`;
  const bytes = buildPkpass({
    serialNumber: `carte-${member.id}`,
    description: "Carte membre Les Dames du Parc",
    logoText: "Les Dames du Parc",
    ...COLORS,
    expirationDate: new Date(endsAt).toISOString(),
    generic: {
      headerFields: [{ key: "saison", label: "SAISON", value: ms?.season ?? member.season }],
      primaryFields: [{ key: "nom", label: "ADHÉRENTE", value: `${member.firstName} ${member.lastName}` }],
      secondaryFields: [
        { key: "numero", label: "N° D'ADHÉRENTE", value: member.memberNumber },
        { key: "validite", label: "VALABLE JUSQU'AU", value: longDate(endsAt) },
      ],
      auxiliaryFields: member.founder ? [{ key: "fondatrice", label: "STATUT", value: "Membre fondatrice" }] : [],
      backFields: [
        { key: "verification", label: "Vérification", value: "Le QR code ouvre la preuve d'adhésion, que l'équipe peut vérifier à tout moment." },
        { key: "espace", label: "Espace membre", value: `${origin}/profil` },
        { key: "asso", label: "Les Dames du Parc", value: "Communauté 100 % féminine de supportrices du Paris Saint-Germain." },
      ],
    },
    barcodes: [{ format: "PKBarcodeFormatQR", message: verifyUrl, messageEncoding: "iso-8859-1", altText: member.memberNumber }],
  });
  return bytes && { bytes, filename: `carte-membre-${member.memberNumber}.pkpass` };
}

/** Billet d'un événement : code-barres Code 128 du numéro de billet, lu par l'application de contrôle. Null si non valable. */
export async function ticketPass(regId: string) {
  const reg = await getRegistration(regId);
  if (!reg || !ticketValid(reg)) return null;
  const event = await getEventAdmin(reg.eventId);
  if (!event) return null;
  const code = reg.ticketCode ?? (await ensureTicketCode(reg.id));
  if (!code) return null;
  const startMs = eventStartMs(event);
  let endMs = event.endTime ? new Date(parisDateTime(event.date, event.endTime)).getTime() : startMs + 4 * 3600_000;
  if (endMs <= startMs) endMs += 24 * 3600_000; // fin après minuit
  const place = [event.address, event.city].filter(Boolean).join(", ");
  const bytes = buildPkpass({
    serialNumber: `billet-${reg.id}-${code}`,
    description: `Billet : ${event.title}`,
    logoText: "Les Dames du Parc",
    ...COLORS,
    relevantDate: isoParis(event.date, event.time),
    expirationDate: new Date(endMs + 6 * 3600_000).toISOString(),
    eventTicket: {
      headerFields: [{ key: "places", label: "PLACES", value: reg.places }],
      primaryFields: [{ key: "evenement", label: "ÉVÉNEMENT", value: event.title }],
      secondaryFields: [
        { key: "date", label: "DATE", value: longDate(event.date) },
        ...(event.time ? [{ key: "heure", label: "HEURE", value: event.time.replace(":", "h") }] : []),
      ],
      auxiliaryFields: [
        ...(event.venue ? [{ key: "lieu", label: "LIEU", value: event.venue }] : []),
        { key: "titulaire", label: "TITULAIRE", value: `${reg.firstName} ${reg.lastName}` },
      ],
      backFields: [
        { key: "numero", label: "N° de billet", value: code },
        ...(place ? [{ key: "adresse", label: "Adresse", value: place }] : []),
        { key: "controle", label: "Contrôle", value: "Présentez ce code-barres à l'entrée. Une pièce d'identité peut être demandée." },
        ...(event.registration.cancellationPolicy ? [{ key: "annulation", label: "Annulation", value: event.registration.cancellationPolicy }] : []),
        { key: "validite", label: "Validité", value: "Si le billet est annulé ou réémis depuis votre espace membre, ce passe n'est plus valable : téléchargez le nouveau." },
      ],
    },
    barcodes: [{ format: "PKBarcodeFormatCode128", message: code, messageEncoding: "iso-8859-1", altText: code }],
  });
  return bytes && { bytes, filename: `billet-${event.id}-${code}.pkpass` };
}
