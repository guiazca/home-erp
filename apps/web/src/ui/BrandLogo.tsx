import { useTranslation } from 'react-i18next';

// HG monogram (reconstruction of the identity board, 19/12/2026; definitive).
// The outline follows currentColor so it works in light and dark themes; the G uses the brand teal.

type BrandLogoProps = {
  /** Height in CSS pixels; width follows the symbol's proportions. */
  size?: number;
  /** Show the "Home ERP" wordmark next to the symbol. */
  withWordmark?: boolean;
  className?: string;
};

const SHAPE =
  'M 5.5 15.5 Q 5.5 5.5 15.5 5.5 H 41 Q 50.75 5.5 50.75 15.5 V 64 H 119.25 V 16 Q 119.25 5.5 130 5.5 H 229 Q 238.25 5.5 238.25 15.5 V 35.75 Q 238.25 45.75 228.25 45.75 H 158.75 V 128.5 H 201.25 Q 206.25 128.5 206.25 123.5 V 111.5 Q 206.25 106.5 201.25 106.5 H 196.5 Q 192 106.5 192 102 V 90 Q 192 84 198 84 H 233 Q 242.5 84 242.5 94 V 156.25 Q 242.5 166.5 232 166.5 H 130 Q 119.25 166.5 119.25 156.25 V 106.5 H 50.75 V 156.25 Q 50.75 166.5 40.5 166.5 H 15.5 Q 5.5 166.5 5.5 156.25 Z';

export function BrandLogo({ size = 24, withWordmark = false, className }: BrandLogoProps) {
  const { t } = useTranslation('common');
  const symbolWidth = (size * 248) / 172;
  return (
    <span
      className={['brand-logo', className ?? ''].join(' ').trim()}
      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
    >
      <svg width={symbolWidth} height={size} viewBox="0 0 248 172" role="img" aria-label={t('brand')} focusable="false">
        <defs>
          <clipPath id="brand-logo-h">
            <rect x="0" y="0" width="124" height="172" />
          </clipPath>
          <clipPath id="brand-logo-g">
            <rect x="124" y="0" width="124" height="172" />
          </clipPath>
        </defs>
        <path
          d={SHAPE}
          fill="none"
          stroke="currentColor"
          strokeWidth="10.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          clipPath="url(#brand-logo-h)"
        />
        <path
          d={SHAPE}
          fill="none"
          stroke="#16B8A6"
          strokeWidth="10.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          clipPath="url(#brand-logo-g)"
        />
      </svg>
      {withWordmark ? <span style={{ fontWeight: 600 }}>{t('brand')}</span> : null}
    </span>
  );
}
