/** Bouton d'ajout à Apple Wallet : télécharge le fichier .pkpass, que l'iPhone (Safari) ou le Mac ouvre directement dans Cartes. */
export function AddToWallet({ href, label = "Ajouter à Apple Wallet", className = "" }: { href: string; label?: string; className?: string }) {
  return (
    <a
      href={href}
      className={`inline-flex h-[52px] items-center justify-center gap-3 rounded-[10px] border border-white/25 bg-black px-6 font-body text-[14.5px] font-medium text-white transition-colors hover:border-white/60 ${className}`}
    >
      <svg aria-hidden viewBox="0 0 28 22" className="h-[18px] w-auto">
        <rect x="1" y="1" width="26" height="20" rx="4" fill="#fff" />
        <rect x="1" y="4" width="26" height="4" fill="#f01634" />
        <rect x="1" y="8" width="26" height="4" fill="#ffb800" />
        <rect x="1" y="12" width="26" height="4" fill="#1b3f8f" />
        <path d="M1 15h8.5a4.5 4.5 0 0 0 9 0H27v2a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4z" fill="#d9dde5" />
      </svg>
      {label}
    </a>
  );
}
