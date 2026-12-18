import { useEffect, useRef, useState } from 'react';
import { AudioLines, Bot, BrainCircuit, Mic, Sparkles, Volume2 } from 'lucide-react';
import { createAssistantScene } from '../three/createAssistantScene.js';

const STATE_COPY = {
  idle: { label: 'stage.idle', hint: 'stage.hintIdle', Icon: Sparkles },
  listening: { label: 'stage.listening', hint: 'stage.hintListening', Icon: Mic },
  thinking: { label: 'stage.thinking', hint: 'stage.hintThinking', Icon: BrainCircuit },
  speaking: { label: 'stage.speaking', hint: 'stage.hintSpeaking', Icon: Volume2 },
};

export default function AssistantStage({ t, stageState = 'idle' }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const state = STATE_COPY[stageState] ? stageState : 'idle';
  const copy = STATE_COPY[state];
  const StatusIcon = copy.Icon;
  const label = copy.label.split('.').reduce((value, key) => value?.[key], t);
  const hint = copy.hint.split('.').reduce((value, key) => value?.[key], t);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let scene = null;
    let cancelled = false;

    const onContextLost = (event) => {
      event.preventDefault();
      setFailed(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    // Wait a frame so the canvas has its final laid-out size.
    const raf = window.requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        scene = createAssistantScene(canvas, { initialState: state });
        sceneRef.current = scene;
      } catch {
        setFailed(true);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      sceneRef.current = null;
      if (scene) scene.dispose();
    };
    // Initialize once on mount; state changes are pushed through setState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setState(state);
  }, [state]);

  return (
    <div className="stage" data-state={state}>
      <div className="stage__halo" aria-hidden="true" />
      <div className="stage__frame">
        <div className="stage__top">
          <span className="stage__live">
            <span className="stage__live-dot" aria-hidden="true" />
            {t.stage.live}
          </span>
          <span className="stage__status" role="status" aria-live="polite">
            <StatusIcon size={15} strokeWidth={2.3} aria-hidden="true" />
            {label}
          </span>
        </div>

        <div className="stage__viewport" role="img" aria-label={t.stage.label}>
          {failed ? (
            <div className="stage__fallback">
              <span className="stage__fallback-icon">
                <Bot size={34} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <strong>{t.stage.fallbackTitle}</strong>
              <p>{t.stage.fallbackText}</p>
            </div>
          ) : (
            <canvas ref={canvasRef} className="stage__canvas" aria-hidden="true" />
          )}
          <div className="stage__ring" aria-hidden="true" />
        </div>

        <div className="stage__bottom">
          <span className={`stage__eq ${state === 'speaking' || state === 'listening' ? 'is-active' : ''}`} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
          <p className="stage__hint">{hint}</p>
          <AudioLines size={18} strokeWidth={2} className="stage__bottom-icon" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
