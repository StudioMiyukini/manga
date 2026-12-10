/*
 * @id      ui.client.barcode
 * @do      dessiner_code_barres
 * @role    ui
 * @layer   ui
 * @human   Dessine l'EAN-13 d'un ISBN en SVG, plein écran, à montrer au libraire.
 *          Le motif vient du module partagé, le même que le serveur pourrait vérifier.
 */
import { useMemo } from 'react';
import { ean13Modules, ean13IsValid } from '../../shared/ean13.ts';

export function Barcode({ isbn13, className = '' }: { isbn13: string; className?: string }) {
  const modules = useMemo(() => {
    if (!ean13IsValid(isbn13)) return null;
    try { return ean13Modules(isbn13); } catch { return null; }
  }, [isbn13]);

  if (!modules) return <p className="text-vermilion text-sm">ISBN non encodable</p>;

  const unit = 2;         // largeur d'un module en px
  const height = 120;
  const width = modules.length * unit;
  const bars: React.ReactElement[] = [];
  for (let i = 0; i < modules.length; i++) {
    if (modules[i] === '1') {
      bars.push(<rect key={i} x={i * unit} y={0} width={unit} height={height} fill="#14110f" />);
    }
  }
  return (
    <div className={`inline-block bg-white p-4 rounded-lg ${className}`}>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" role="img"
           aria-label={`Code-barres EAN-13 ${isbn13}`} style={{ maxWidth: 520 }}>
        {bars}
      </svg>
      <p className="text-center text-ink font-mono tracking-[0.3em] mt-2 text-lg">{isbn13}</p>
    </div>
  );
}
