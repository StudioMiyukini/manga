/*
 * @id      ui.client.scanner
 * @do      scanner_isbn_camera
 * @role    ui
 * @layer   ui
 * @human   Scan d'un code-barres via la caméra (BarcodeDetector natif). Si le
 *          navigateur ne le supporte pas, on n'affiche rien : la saisie clavier
 *          (toujours présente à côté) prend le relais. Repli ZXing : à venir.
 */
import { useEffect, useRef, useState } from 'react';

type Detector = { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

export function scannerSupported(): boolean {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window;
}

export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor) { setError('Scan non supporté sur ce navigateur — saisis l\'ISBN à la main.'); return; }
    const detector = new Ctor({ formats: ['ean_13'] });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped) return;
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(v);
            if (codes[0]?.rawValue) { onCode(codes[0].rawValue); return; }
          } catch { /* frame ratée, on continue */ }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setError('Caméra indisponible — autorise l\'accès ou saisis l\'ISBN à la main.');
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach(t => t.stop());
    };
  }, [onCode]);

  return (
    <div className="relative rounded-xl overflow-hidden bg-black aspect-[3/4] max-w-sm mx-auto">
      <video ref={videoRef} className="w-full h-full object-cover" playsInline muted />
      <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-24 border-2 border-vermilion/80 rounded-lg pointer-events-none" />
      {error && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm bg-black/70">{error}</p>}
      <button onClick={onClose} className="absolute top-2 right-2 bg-black/60 rounded-full w-9 h-9 text-lg" aria-label="Fermer">✕</button>
    </div>
  );
}
