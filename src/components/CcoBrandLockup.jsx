import { useEffect, useRef } from 'react';
import gsap from 'gsap';

const CCO_LETTERS = ['C', 'C', 'O'];

/**
 * Marca unificada PTM + CCO (Opción 1 — Limpio con separador fino y animación GSAP).
 * Sin etiquetas SYSTEM, WMS ni En línea/Operativo.
 */
export default function CcoBrandLockup({ variant = 'navbar', collapsed = false }) {
  const rootRef = useRef(null);
  const logoRef = useRef(null);
  const dividerRef = useRef(null);
  const lettersRef = useRef([]);
  const shineRef = useRef(null);
  const subtitleRef = useRef(null);

  const isSidebar = variant === 'sidebar';

  useEffect(() => {
    if (!rootRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      if (logoRef.current) {
        tl.fromTo(
          logoRef.current,
          { opacity: 0, x: -6 },
          { opacity: 1, x: 0, duration: 0.4, clearProps: 'transform' },
          0
        );
      }

      if (dividerRef.current) {
        tl.fromTo(
          dividerRef.current,
          { scaleY: 0, opacity: 0 },
          { scaleY: 1, opacity: 1, duration: 0.32, transformOrigin: 'center center' },
          0.1
        );
      }

      const letters = lettersRef.current.filter(Boolean);
      if (letters.length > 0) {
        tl.fromTo(
          letters,
          { y: 7, opacity: 0, scale: 0.9 },
          {
            y: 0,
            opacity: 1,
            scale: 1,
            duration: 0.42,
            stagger: 0.065,
            ease: 'back.out(2.1)',
            clearProps: 'transform'
          },
          0.14
        );
      }

      if (subtitleRef.current) {
        tl.fromTo(
          subtitleRef.current,
          { opacity: 0, y: 4 },
          { opacity: 1, y: 0, duration: 0.35, clearProps: 'transform' },
          0.32
        );
      }

      if (shineRef.current) {
        tl.fromTo(
          shineRef.current,
          { xPercent: -130, opacity: 0 },
          { xPercent: 180, opacity: 0.85, duration: 0.75, ease: 'power2.inOut' },
          0.42
        ).set(shineRef.current, { opacity: 0 });
      }
    }, rootRef);

    return () => ctx.revert();
  }, [collapsed]);

  const handleHover = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const letters = lettersRef.current.filter(Boolean);
    if (!letters.length) return;

    gsap.killTweensOf(letters);
    const tl = gsap.timeline();
    tl.to(letters, {
      y: -2.5,
      color: '#ea580c',
      duration: 0.16,
      stagger: 0.045,
      ease: 'power2.out'
    }).to(
      letters,
      {
        y: 0,
        color: '#0f172a',
        duration: 0.28,
        stagger: 0.045,
        ease: 'elastic.out(1, 0.5)',
        clearProps: 'transform,color'
      },
      '-=0.06'
    );

    if (shineRef.current) {
      gsap.fromTo(
        shineRef.current,
        { xPercent: -130, opacity: 0.75 },
        { xPercent: 180, opacity: 0, duration: 0.65, ease: 'power2.inOut', overwrite: 'auto' }
      );
    }
  };

  if (collapsed) {
    return (
      <div
        ref={rootRef}
        onMouseEnter={handleHover}
        className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--sidebar-border)] bg-[var(--surface-card)] shadow-sm select-none"
        title="CCO · Control Operacional"
        aria-label="CCO · Control Operacional"
      >
        <span className="inline-flex font-brand text-[12px] font-black tracking-tight text-slate-900">
          {CCO_LETTERS.map((ch, idx) => (
            <span
              key={idx}
              ref={(el) => {
                lettersRef.current[idx] = el;
              }}
              className="inline-block"
            >
              {ch}
            </span>
          ))}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      onMouseEnter={handleHover}
      className={`flex min-w-0 items-center ${isSidebar ? 'gap-2.5' : 'gap-2.5 sm:gap-3.5'}`}
    >
      <img
        ref={logoRef}
        src="/logo-ptm.png"
        alt="PTM Health Care"
        className={`w-auto shrink-0 object-contain transition-transform duration-300 group-hover:scale-[1.03] ${
          isSidebar ? 'h-7' : 'h-7 sm:h-8'
        }`}
      />

      <span
        ref={dividerRef}
        aria-hidden="true"
        className={`w-px shrink-0 bg-slate-200 ${isSidebar ? 'h-7' : 'h-7 sm:h-8'}`}
      />

      <div className="min-w-0 flex flex-col justify-center leading-none">
        <div className="relative inline-flex w-fit overflow-hidden">
          <span
            className={`inline-flex font-brand font-black tracking-tight text-slate-900 ${
              isSidebar ? 'text-[16px]' : 'text-[18px] sm:text-[21px]'
            }`}
          >
            {CCO_LETTERS.map((ch, idx) => (
              <span
                key={idx}
                ref={(el) => {
                  lettersRef.current[idx] = el;
                }}
                className="inline-block"
              >
                {ch}
              </span>
            ))}
          </span>
          <span
            ref={shineRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/75 to-transparent opacity-0"
          />
        </div>
        <span
          ref={subtitleRef}
          className={`mt-0.5 truncate font-semibold text-slate-400 ${
            isSidebar ? 'text-[9.5px] tracking-[0.04em]' : 'text-[9.5px] sm:text-[10.5px] tracking-[0.04em]'
          }`}
        >
          Control Operacional
        </span>
      </div>
    </div>
  );
}
