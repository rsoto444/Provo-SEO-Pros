type Props = { footer?: boolean };

export default function BrandLogo({ footer = false }: Props) {
  return (
    <a href="/" className={footer ? "psp-brand psp-brand-footer" : "psp-brand"}>
      {/* Pre-sized WebP files avoid serving the larger metadata logo. */}
      <img
        src="/images/psp-logo-blue-480.webp"
        srcSet="/images/psp-logo-blue-480.webp 480w, /images/psp-logo-blue-720.webp 720w"
        sizes={footer ? "240px" : "220px"}
        width={240}
        height={75}
        alt="Provo SEO Pros"
        loading={footer ? "lazy" : "eager"}
        fetchPriority={footer ? "low" : "high"}
        decoding="async"
      />
    </a>
  );
}
