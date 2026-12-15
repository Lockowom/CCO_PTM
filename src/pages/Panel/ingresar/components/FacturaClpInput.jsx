import { useRef, useState } from 'react';
import { formatFacturaClp, parseFacturaClp } from '../clp';

export default function FacturaClpInput({ value, onChange, onValidityChange }) {
  const [error, setError] = useState('');
  const [invalidDraft, setInvalidDraft] = useState(null);
  const inputRef = useRef(null);
  const handleChange = (event) => {
    const input = event.target;
    const raw = input.value;
    const cursorDigits = raw.slice(0, input.selectionStart ?? raw.length).replace(/\D/g, '').length;
    const parsed = parseFacturaClp(raw);
    setError(parsed.error);
    onValidityChange?.(!parsed.error);
    if (parsed.error) {
      setInvalidDraft(raw);
      return;
    }
    setInvalidDraft(null);
    onChange(parsed.value);
    requestAnimationFrame(() => {
      if (document.activeElement !== inputRef.current) return;
      const formatted = inputRef.current.value;
      let position = 0;
      let digits = 0;
      while (position < formatted.length && digits < cursorDigits) {
        if (/\d/.test(formatted[position])) digits++;
        position++;
      }
      inputRef.current.setSelectionRange(position, position);
    });
  };
  return (
    <div>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="shrink-0 font-semibold text-slate-500">$</span>
        <input ref={inputRef} type="text" inputMode="decimal" aria-label="Valor factura en pesos chilenos"
          aria-invalid={!!error} value={invalidDraft ?? formatFacturaClp(value)} onChange={handleChange}
          className="field-input min-w-0" placeholder="0" />
        <span className="shrink-0 text-xs font-semibold text-slate-500">CLP</span>
      </div>
      {error ? <p role="alert" className="mt-1 text-xs text-red-600">{error}</p> :
        <p className="mt-1 text-xs text-slate-500">Pesos chilenos; por ejemplo, $ 439.285 o $ 1.234,50.</p>}
    </div>
  );
}
