import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import forge from "node-forge";

/**
 * Fichiers Apple Wallet (.pkpass) signés côté serveur.
 *
 * Configuration (variables d'environnement, jamais dans le code) :
 * - APPLE_WALLET_P12 : certificat « Pass Type ID » exporté au format .p12, encodé en base64
 *   (ou APPLE_WALLET_P12_FILE : chemin du fichier .p12 sur le serveur) ;
 * - APPLE_WALLET_P12_PASSWORD : mot de passe choisi à l'export du .p12 ;
 * - APPLE_WALLET_WWDR : certificat intermédiaire Apple WWDR (G4), PEM ou base64 du .cer
 *   (ou APPLE_WALLET_WWDR_FILE : chemin du fichier).
 * L'identifiant du type de passe et l'identifiant d'équipe sont lus dans le certificat lui-même ;
 * APPLE_WALLET_PASS_TYPE_ID et APPLE_WALLET_TEAM_ID permettent de les forcer si besoin.
 */

interface Signer {
  cert: forge.pki.Certificate;
  key: forge.pki.PrivateKey;
  wwdr: forge.pki.Certificate;
  passTypeIdentifier: string;
  teamIdentifier: string;
}

function secretBytes(name: string): Buffer | null {
  const file = process.env[`${name}_FILE`];
  if (file) return readFileSync(file);
  const v = process.env[name]?.trim();
  if (!v) return null;
  if (v.startsWith("-----BEGIN")) return Buffer.from(v.replace(/\\n/g, "\n"));
  return Buffer.from(v.replace(/\s+/g, ""), "base64");
}

function certFrom(bytes: Buffer): forge.pki.Certificate {
  const text = bytes.toString("latin1");
  if (text.includes("-----BEGIN CERTIFICATE-----")) return forge.pki.certificateFromPem(text);
  return forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(text)));
}

const attr = (c: forge.pki.Certificate, short: string, oid?: string) =>
  String((c.subject.getField(short) ?? (oid ? c.subject.getField({ type: oid }) : null))?.value ?? "");

let cached: { at: number; signer: Signer | null; error?: string } | null = null;

function loadSigner(): { signer: Signer | null; error?: string } {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached;
  let result: { signer: Signer | null; error?: string };
  try {
    const p12 = secretBytes("APPLE_WALLET_P12");
    const wwdrBytes = secretBytes("APPLE_WALLET_WWDR");
    if (!p12 || !wwdrBytes) {
      result = { signer: null };
    } else {
      const parsed = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(p12.toString("latin1"))), process.env.APPLE_WALLET_P12_PASSWORD ?? "");
      const cert = parsed.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag]?.[0]?.cert;
      const key =
        parsed.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag]?.[0]?.key ??
        parsed.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag]?.[0]?.key;
      if (!cert || !key) throw new Error("certificat ou clé privée absents du fichier .p12");
      const passTypeIdentifier = process.env.APPLE_WALLET_PASS_TYPE_ID || attr(cert, "UID", "0.9.2342.19200300.100.1.1");
      const teamIdentifier = process.env.APPLE_WALLET_TEAM_ID || attr(cert, "OU");
      if (!passTypeIdentifier.startsWith("pass.")) throw new Error("identifiant de type de passe introuvable (pass.…)");
      if (!teamIdentifier) throw new Error("identifiant d'équipe introuvable");
      if (cert.validity.notAfter.getTime() < Date.now()) throw new Error("certificat Pass Type ID expiré");
      result = { signer: { cert, key, wwdr: certFrom(wwdrBytes), passTypeIdentifier, teamIdentifier } };
    }
  } catch (e) {
    result = { signer: null, error: e instanceof Error ? e.message : String(e) };
    console.error("[wallet] configuration Apple Wallet invalide :", result.error);
  }
  cached = { at: Date.now(), ...result };
  return result;
}

/** Vrai si le certificat Apple Wallet est configuré et lisible. */
export const walletConfigured = () => Boolean(loadSigner().signer);

/* ---------- Archive zip (méthode « stockée », suffisante pour un .pkpass) ---------- */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: Array<[string, Buffer]>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // noms en UTF-8
    local.writeUInt16LE(0, 8); // stocké
    local.writeUInt32LE(0x00210000, 10); // 1er janvier 1980, 00:00
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(0x00210000, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += local.length + n.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

/* ---------- Signature ---------- */

function sign(manifest: Buffer, s: Signer): Buffer {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifest.toString("latin1"));
  p7.addCertificate(s.cert);
  p7.addCertificate(s.wwdr);
  p7.addSigner({
    key: s.key as forge.pki.rsa.PrivateKey,
    certificate: s.cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), "latin1");
}

const ASSETS = ["icon.png", "icon@2x.png", "icon@3x.png", "logo.png", "logo@2x.png", "logo@3x.png"];
let assetCache: Array<[string, Buffer]> | null = null;
function assets() {
  assetCache ??= ASSETS.map((f) => [f, readFileSync(path.join(process.cwd(), "src/lib/server/wallet/assets", f))]);
  return assetCache;
}

/** Contenu de pass.json fourni par l'appelant, sans les identifiants (ajoutés ici depuis le certificat). */
export type PassContent = Record<string, unknown> & { serialNumber: string; description: string };

/** Construit le fichier .pkpass signé ; null si Apple Wallet n'est pas configuré. */
export function buildPkpass(content: PassContent): Buffer | null {
  const s = loadSigner().signer;
  if (!s) return null;
  const pass = {
    formatVersion: 1,
    passTypeIdentifier: s.passTypeIdentifier,
    teamIdentifier: s.teamIdentifier,
    organizationName: "Les Dames du Parc",
    ...content,
  };
  const files: Array<[string, Buffer]> = [["pass.json", Buffer.from(JSON.stringify(pass), "utf8")], ...assets()];
  const manifest = Buffer.from(JSON.stringify(Object.fromEntries(files.map(([n, d]) => [n, createHash("sha1").update(d).digest("hex")]))), "utf8");
  return zip([...files, ["manifest.json", manifest], ["signature", sign(manifest, s)]]);
}

export const pkpassResponse = (bytes: Buffer, filename: string) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.apple.pkpass",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
