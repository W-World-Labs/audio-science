import { useEffect, useRef } from 'react';

interface WaveformOverlayProps {
  timeDomainData: Uint8Array | null;
}

export function WaveformOverlay({ timeDomainData }: WaveformOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const devicePixelRatio = window.devicePixelRatio || 1;

    canvas.width = Math.floor(width * devicePixelRatio);
    canvas.height = Math.floor(height * devicePixelRatio);
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);

    context.clearRect(0, 0, width, height);
    context.fillStyle = 'rgba(255, 255, 255, 0.02)';
    context.fillRect(0, 0, width, height);

    context.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    context.lineWidth = 1;
    const centerY = height / 2;
    context.beginPath();
    context.moveTo(0, centerY);
    context.lineTo(width, centerY);
    context.stroke();

    if (!timeDomainData || timeDomainData.length === 0) {
      return;
    }

    context.strokeStyle = '#00d4ff';
    context.lineWidth = 1.8;
    context.beginPath();

    for (let index = 0; index < timeDomainData.length; index += 1) {
      const x = (index / Math.max(timeDomainData.length - 1, 1)) * width;
      const normalized = timeDomainData[index] / 255;
      const inset = 2;
      const y = inset + (1 - normalized) * Math.max(1, height - inset * 2);

      if (index === 0) {
        context.moveTo(x, y);
      } else {
        context.lineTo(x, y);
      }
    }

    context.stroke();
  }, [timeDomainData]);

  return <canvas ref={canvasRef} className="waveform-canvas" />;
}
