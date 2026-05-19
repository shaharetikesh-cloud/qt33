const logoSrc = `${import.meta.env.BASE_URL}qt33-brand-logo.png`

export default function Qt33OffsiteBrand({
  variant = 'login',
  onRefresh,
  refreshLabel = 'Refresh current page',
}) {
  const img = (
    <img
      src={logoSrc}
      alt="qt33.in — Substation DLR and Reports"
      loading={variant === 'header' ? 'lazy' : 'eager'}
      decoding="async"
    />
  )

  if (typeof onRefresh === 'function') {
    return (
      <button
        type="button"
        className={`qt33-brand-link qt33-brand-link--${variant} qt33-brand-link--refresh`}
        onClick={(event) => {
          event.preventDefault()
          onRefresh(event)
        }}
        title={refreshLabel}
        aria-label={refreshLabel}
      >
        {img}
      </button>
    )
  }

  return (
    <a
      className={`qt33-brand-link qt33-brand-link--${variant}`}
      href="/"
      title="QT - Unified Substation ERP Dashboard"
    >
      {img}
    </a>
  )
}
