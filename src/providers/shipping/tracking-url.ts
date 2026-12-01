const TRACKING_PAGE = 'https://www.melhorrastreio.com.br/rastreio/';

export function trackingUrlOf(trackingCode: string): string {
  return `${TRACKING_PAGE}${encodeURIComponent(trackingCode)}`;
}
