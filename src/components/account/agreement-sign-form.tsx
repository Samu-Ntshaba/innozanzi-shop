"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      className="w-full rounded-lg bg-[#071b33] px-5 py-3 font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      disabled={disabled || pending}
    >
      {pending ? "Signing…" : "Sign agreement"}
    </button>
  );
}

/**
 * Sign the partner agreement on screen: draw with a finger, pen or mouse.
 * The drawing is sent as a PNG with the typed legal name and consent.
 */
export function AgreementSignForm({
  action,
  agreementId,
  defaultName,
}: {
  action: (formData: FormData) => void | Promise<void>;
  agreementId: string;
  defaultName: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [signature, setSignature] = useState("");
  const [name, setName] = useState(defaultName);
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(ratio, ratio);
      context.lineWidth = 2.5;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.strokeStyle = "#071b33";
      setSignature("");
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function start(event: React.PointerEvent<HTMLCanvasElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    last.current = point(event);
    const context = event.currentTarget.getContext("2d");
    if (context && last.current) {
      context.beginPath();
      context.arc(last.current.x, last.current.y, 1, 0, Math.PI * 2);
      context.fillStyle = "#071b33";
      context.fill();
    }
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const context = event.currentTarget.getContext("2d");
    const next = point(event);
    if (context) {
      context.beginPath();
      context.moveTo(last.current.x, last.current.y);
      context.lineTo(next.x, next.y);
      context.stroke();
    }
    last.current = next;
  }

  function end() {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    if (canvasRef.current) setSignature(canvasRef.current.toDataURL("image/png"));
  }

  function clear() {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height);
    setSignature("");
  }

  return (
    <form action={action} className="grid gap-4">
      <input name="agreementId" type="hidden" value={agreementId} />
      <input name="signatureImage" type="hidden" value={signature} />
      <label className="text-sm font-semibold">
        Your full legal name
        <input
          autoComplete="name"
          className="mt-1 w-full rounded-lg border bg-white px-3 py-3"
          name="legalName"
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
      </label>
      <div>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Draw your signature</span>
          <button className="text-sm font-semibold text-sky-700 underline" onClick={clear} type="button">
            Clear
          </button>
        </div>
        <canvas
          aria-label="Signature pad. Draw your signature with your finger, pen or mouse."
          className="mt-1 h-44 w-full touch-none rounded-lg border-2 border-dashed border-slate-300 bg-white"
          onPointerCancel={end}
          onPointerDown={start}
          onPointerLeave={end}
          onPointerMove={move}
          onPointerUp={end}
          ref={canvasRef}
          role="img"
        />
        <p className="mt-1 text-xs text-slate-500">{signature ? "Signature captured." : "Use your finger on a phone, or your mouse on a computer."}</p>
      </div>
      <label className="flex gap-3 rounded-lg border bg-white p-3 text-sm">
        <input checked={agreed} className="mt-0.5" name="consent" onChange={(event) => setAgreed(event.target.checked)} type="checkbox" />
        <span>I have read the agreement above and agree to be bound by it. I understand that my drawn signature is a legal electronic signature.</span>
      </label>
      <SubmitButton disabled={!signature || !agreed || name.trim().length < 2} />
    </form>
  );
}
