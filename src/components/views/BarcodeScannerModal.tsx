import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, ImageUp, Keyboard, RefreshCw } from 'lucide-react';
import { Button, FieldLabel, Input, Modal, StatusText } from '../ui/Primitives';

const SUPPORTED_FORMATS = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.QR_CODE,
];

// Gentle confirmation tone on successful scan via Web Audio API (no external sound files needed)
function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.09);
    setTimeout(() => ctx.close().catch(() => {}), 200);
  } catch {
    // Ignore audio errors in muted/restricted environments
  }
}

export interface ScanFeedback {
  code: string;
  matched: boolean;
  message: string;
}

export function BarcodeScannerModal({
  open,
  title = 'Scan Product Barcode',
  subtitle = 'Point your camera at a barcode/QR code, upload a photo, or type/scan with a USB scanner.',
  continuousDefault = false,
  onClose,
  onCodeDetected,
}: {
  open: boolean;
  title?: string;
  subtitle?: string;
  continuousDefault?: boolean;
  onClose: () => void;
  /** Returns feedback describing whether the scanned code matched an item. */
  onCodeDetected: (code: string) => ScanFeedback;
}) {
  const reactId = useId();
  const readerElementId = `barcode-reader-${reactId.replace(/:/g, '')}`;
  const qrRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState('');
  const [continuous, setContinuous] = useState(continuousDefault);
  const [manualCode, setManualCode] = useState('');
  const [lastFeedback, setLastFeedback] = useState<ScanFeedback | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const continuousRef = useRef(continuous);
  useEffect(() => {
    continuousRef.current = continuous;
  }, [continuous]);

  const onCodeDetectedRef = useRef(onCodeDetected);
  useEffect(() => {
    onCodeDetectedRef.current = onCodeDetected;
  }, [onCodeDetected]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const stopCamera = async () => {
    const instance = qrRef.current;
    if (!instance) return;
    qrRef.current = null;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      instance.clear();
    } catch {
      // Ignore cleanup errors when modal unmounts quickly
    }
  };

  const handleDecoded = (decodedText: string) => {
    const cleaned = decodedText.trim();
    if (!cleaned) return;
    const now = Date.now();
    // 1.3s debounce on identical code so holding steady doesn't double-add accidentally
    if (lastScanRef.current.code === cleaned && now - lastScanRef.current.at < 1300) {
      return;
    }
    lastScanRef.current = { code: cleaned, at: now };
    playScanBeep();
    const feedback = onCodeDetectedRef.current(cleaned);
    setLastFeedback(feedback);
    if (!continuousRef.current && feedback.matched) {
      stopCamera().finally(() => onCloseRef.current());
    }
  };

  const startCamera = async (targetFacing: 'environment' | 'user') => {
    await stopCamera();
    setCameraState('starting');
    setCameraError('');
    try {
      const html5Qr = new Html5Qrcode(readerElementId, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      qrRef.current = html5Qr;
      await html5Qr.start(
        { facingMode: targetFacing },
        {
          fps: 10,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const w = Math.min(300, Math.floor(viewfinderWidth * 0.82));
            const h = Math.min(180, Math.floor(viewfinderHeight * 0.56));
            return { width: Math.max(180, w), height: Math.max(110, h) };
          },
          aspectRatio: 1.5,
        },
        (decodedText) => {
          handleDecoded(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
      setCameraState('active');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setCameraState('error');
      if (/NotAllowedError|Permission|denied/i.test(msg)) {
        setCameraError(
          'Camera permission was denied. Allow camera access in your browser settings, or upload a barcode image / enter the code manually below.'
        );
      } else if (/NotFoundError|no camera|requested device not found/i.test(msg)) {
        setCameraError(
          'No camera detected on this device. You can upload a barcode photo or use manual / USB scanner input below.'
        );
      } else {
        setCameraError(
          'Unable to start live camera feed. Try uploading a barcode photo or entering the code manually below.'
        );
      }
      await stopCamera();
    }
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setCameraState('idle');
      setCameraError('');
      setLastFeedback(null);
      setManualCode('');
      return;
    }
    setContinuous(continuousDefault);
    // Defer one tick so the modal DOM node with readerElementId exists
    const timer = setTimeout(() => {
      startCamera(facingMode);
    }, 120);
    return () => {
      clearTimeout(timer);
      stopCamera();
    };
  }, [open, facingMode]);

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');
    try {
      await stopCamera();
      const scanner = new Html5Qrcode(readerElementId, {
        formatsToSupport: SUPPORTED_FORMATS,
        verbose: false,
      });
      const result = await scanner.scanFile(file, true);
      scanner.clear();
      handleDecoded(result);
      // Restart camera if staying open in continuous mode
      if (continuousRef.current) {
        startCamera(facingMode);
      }
    } catch {
      setLastFeedback({
        code: '',
        matched: false,
        message: 'No readable barcode found in the selected image. Try a sharper, well-lit photo.',
      });
      if (open) startCamera(facingMode);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    const feedback = onCodeDetected(cleaned);
    setLastFeedback(feedback);
    setManualCode('');
    if (!continuous && feedback.matched) {
      stopCamera().finally(() => onClose());
    }
  };

  return (
    <Modal
      open={open}
      title={title}
      subtitle={subtitle}
      onClose={() => {
        stopCamera().finally(() => onClose());
      }}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        {/* Live Camera Viewport */}
        <div className="relative bg-slate-900 rounded-md overflow-hidden border border-slate-200 min-h-[220px] flex items-center justify-center">
          <div id={readerElementId} className="w-full" />
          {cameraState === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-white text-xs gap-2">
              <Camera className="w-5 h-5 text-emerald-300" />
              <span>Requesting camera access...</span>
            </div>
          )}
          {cameraState === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-200 px-6 text-center gap-3">
              <Camera className="w-6 h-6 text-slate-400" />
              <p className="text-xs leading-relaxed">{cameraError}</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => startCamera(facingMode)}
              >
                Retry Camera
              </Button>
            </div>
          )}
        </div>

        {/* Camera Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={continuous}
              onChange={(e) => setContinuous(e.target.checked)}
              className="rounded border-slate-300 text-[#0f5c52] focus:ring-[#0f5c52]"
            />
            Keep open for multiple scans
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageFile}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImageUp className="w-3.5 h-3.5" /> Scan Image
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
              }
            >
              <RefreshCw className="w-3.5 h-3.5" /> Switch Cam
            </Button>
          </div>
        </div>

        {/* Last scan feedback */}
        {lastFeedback && (
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-md border text-xs flex items-center justify-between gap-3 ${
              lastFeedback.matched
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <span className="leading-snug">{lastFeedback.message}</span>
            <StatusText tone={lastFeedback.matched ? 'positive' : 'warning'}>
              {lastFeedback.matched ? 'Matched' : 'Not found'}
            </StatusText>
          </div>
        )}

        {/* Manual / USB Scanner Input */}
        <form onSubmit={handleManualSubmit} className="pt-3 border-t border-slate-200 space-y-2">
          <FieldLabel htmlFor="manual-barcode" hint="USB / Bluetooth scanner or keyboard">
            <span className="inline-flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5 text-slate-400" />
              Enter Barcode or SKU
            </span>
          </FieldLabel>
          <div className="flex gap-2">
            <Input
              id="manual-barcode"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="e.g., 8901234560012 or RICE-SM-25"
              className="font-mono"
            />
            <Button type="submit" variant="primary" size="sm" disabled={!manualCode.trim()}>
              Submit
            </Button>
          </div>
          <p className="text-[11px] text-slate-500">
            Supports EAN-13, EAN-8, UPC-A/E, Code 128, Code 39, and QR codes. Matches both product barcode and SKU.
          </p>
        </form>
      </div>
    </Modal>
  );
}
