import { notifyPrintPreviewAdAction } from './mobileAds'

/** Trigger the standard ReportActions print control on a ref container. */
export function triggerReportPrint(reportActionsRef) {
  reportActionsRef.current?.querySelector('[data-report-action="print-pdf"]')?.click()
}

/** Scroll an element into view by id. */
export function scrollToElement(elementId) {
  document.getElementById(elementId)?.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
  })
}

/** Print a single DOM subtree (used for local-scope history events). */
export function printHtmlElement(element) {
  notifyPrintPreviewAdAction()
  if (!element || typeof window === 'undefined') {
    return
  }

  const printWindow = window.open('', '_blank', 'noopener,noreferrer,width=900,height=700')
  if (!printWindow) {
    return
  }

  printWindow.document.write(`
    <!doctype html>
    <html>
      <head>
        <title>Print</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
          h1 { font-size: 1.25rem; margin: 0 0 12px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; vertical-align: top; }
          th { background: #f8fafc; width: 32%; }
        </style>
      </head>
      <body>${element.innerHTML}</body>
    </html>
  `)
  printWindow.document.close()
  printWindow.focus()
  printWindow.print()
  printWindow.close()
}
