import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { GuestSession } from '../src/rail/guest';
import { initRailwayPwa } from '../src/rail/guest/pwa';
import { decodeArtManifest } from '../src/rail/catalog/artwork';
import {
  createIndianPlayableScenario,
  INDIAN_HUB_CHOICES,
  INDIAN_STARTER_CHOICES,
  type IndianDifficulty,
  type IndianHubId,
  type IndianStarterModelId,
} from '../src/rail/guest/private-indian-scenarios';
import { RailwayGuestShell } from '../src/ui/railway/GuestShell';
import { RailwayMapScreen } from '../src/ui/railway/MapScreen';
import { ModelArtwork, PrivateArtManifestContext } from '../src/ui/railway/ModelArtwork';

const DB_NAME = 'railway-private-india-v1';
const CHOICE_KEY = 'railway_private_choice_v1';

interface SavedChoice {
  companyName: string;
  difficulty: IndianDifficulty;
  baseStationId: IndianHubId;
  starterModelId: IndianStarterModelId;
  seed: number;
}

function loadChoice(): SavedChoice {
  try {
    const raw = localStorage.getItem(CHOICE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedChoice>;
      if (parsed.companyName && parsed.difficulty && parsed.baseStationId && parsed.starterModelId) {
        return {
          companyName: parsed.companyName,
          difficulty: parsed.difficulty,
          baseStationId: parsed.baseStationId,
          starterModelId: parsed.starterModelId,
          seed: parsed.seed ?? 20261130,
        };
      }
    }
  } catch {
    // fallback to default choice
  }
  return {
    companyName: 'Bharat Express Rail',
    difficulty: 'easy',
    baseStationId: 's-hwh',
    starterModelId: 'rc-ep-01',
    seed: 20261130,
  };
}

type StartupStage = 'session' | 'save-check';
type EntryStatus = 'absent' | 'present' | 'incomplete';
interface PrivateStartupProps {
  onStage: (stage: StartupStage) => void;
  onReady: () => void;
  onError: (error: unknown) => void;
}

function PrivatePlayApp({ onStage, onReady, onError }: PrivateStartupProps) {
  const [choice, setChoice] = useState<SavedChoice>(() => loadChoice());
  const [scenario, setScenario] = useState<Awaited<ReturnType<typeof createIndianPlayableScenario>> | null>(null);
  const [builtKey, setBuiltKey] = useState('');
  const [pwa, setPwa] = useState({ offlineReady: false, updateReady: false });
  const [artManifest, setArtManifest] = useState<unknown>(null);
  const [bootError, setBootError] = useState('');
  const sessionRef = useRef<GuestSession | null>(null);
  const [entryStatus, setEntryStatus] = useState<EntryStatus | null>(null);
  const [starterVisualReady, setStarterVisualReady] = useState(false);
  const startupFinished = useRef(false);
  const onEntryReady = useCallback((status: EntryStatus) => {
    onStage('save-check');
    setEntryStatus(status);
  }, [onStage]);
  const onStarterVisualReady = useCallback(() => setStarterVisualReady(true), []);

  const keyFor = (c: SavedChoice) => JSON.stringify([c.companyName, c.difficulty, c.baseStationId, c.starterModelId, c.seed]);

  useEffect(() => {
    let alive = true;
    // Offline cache registration remains background work; it is not fabricated into the percentage.
    void initRailwayPwa(setPwa).catch(e => { if (alive) setBootError(String(e)); });
    void fetch('./private-art-manifest.json')
      .then(r => { if (!r.ok) throw Error('Private art manifest unavailable'); return r.json(); })
      .then(m => { const checked = decodeArtManifest(m); if (alive) setArtManifest(checked); })
      .catch(e => { if (alive) onError(e); });
    return () => { alive = false; };
  }, [onError]);

  // The first shell is committed only after the real save check. Wait for its visible
  // hero and selected starter visual (verified image or honest fallback), not all 18 models.
  useEffect(() => {
    if (startupFinished.current || !scenario || !artManifest || !entryStatus ||
        (entryStatus === 'absent' && !starterVisualReady)) return;
    let live = true;
    void (async () => {
      const hero = document.querySelector<HTMLImageElement>('#root .rf-hero img');
      if (hero) await hero.decode();
      if (!live || startupFinished.current) return;
      startupFinished.current = true;
      onReady();
    })().catch(e => { if (live) onError(e); });
    return () => { live = false; };
  }, [scenario, artManifest, entryStatus, starterVisualReady, onReady, onError]);

  useEffect(() => {
    let alive = true;
    const init = async () => {
      try {
        const sc = await createIndianPlayableScenario(choice, {
          privatePlayDatabaseName: DB_NAME,
          allowPrivateMap: true,
        });
        if (!alive) {
          sc.session.close();
          return;
        }
        sessionRef.current = sc.session;
        setScenario(sc);
        setBuiltKey(keyFor(choice));
        onStage('session');
      } catch (e) {
        if (alive) onError(e);
      }
    };
    void init();
    return () => {
      alive = false;
      sessionRef.current?.close();
    };
  }, []);

  async function prepareStart(): Promise<GuestSession> {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
    if (scenario && builtKey === keyFor(choice)) {
      return scenario.session;
    }
    sessionRef.current?.close();
    const sc = await createIndianPlayableScenario(choice, {
      privatePlayDatabaseName: DB_NAME,
      allowPrivateMap: true,
    });
    sessionRef.current = sc.session;
    setScenario(sc);
    setBuiltKey(keyFor(choice));
    return sc.session;
  }

  const starterRef = scenario?.catalog.reference(choice.starterModelId);

  const setupPanel = (
    <section className="rf-sub" aria-label="Company setup">
      <h3>Found Your Railway Company</h3>
      <label>
        Company Name
        <input
          aria-label="Company Name"
          maxLength={40}
          value={choice.companyName}
          onChange={e => setChoice(prev => ({ ...prev, companyName: e.target.value || 'Bharat Rail' }))}
        />
      </label>

      <h4>Difficulty Mode</h4>
      <div className="rf-grid-2">
        <button
          type="button"
          className="rf-chip-btn"
          aria-pressed={choice.difficulty === 'easy'}
          onClick={() => setChoice(prev => ({ ...prev, difficulty: 'easy' }))}
        >
          <strong>Easy (Standard)</strong>
          <small>₹5 Cr capital · Commuter grant · Gentle shocks</small>
        </button>
        <button
          type="button"
          className="rf-chip-btn"
          aria-pressed={choice.difficulty === 'realism'}
          onClick={() => setChoice(prev => ({ ...prev, difficulty: 'realism' }))}
        >
          <strong>Realism</strong>
          <small>₹2.2 Cr capital · Ticket audits · Tight margins</small>
        </button>
      </div>

      <h4>Starting Hub</h4>
      <div className="rf-grid-2">
        {INDIAN_HUB_CHOICES.map(h => (
          <button
            key={h.id}
            type="button"
            className="rf-chip-btn"
            aria-pressed={choice.baseStationId === h.id}
            onClick={() => setChoice(prev => ({ ...prev, baseStationId: h.id }))}
          >
            <strong>{h.name}</strong>
            <small>{h.zone}</small>
          </button>
        ))}
      </div>

      <h4>Starter Trainset</h4>
      <div className="rf-grid-2">
        {INDIAN_STARTER_CHOICES.map(st => (
          <button
            key={st.modelId}
            type="button"
            className="rf-chip-btn"
            aria-pressed={choice.starterModelId === st.modelId}
            onClick={() => setChoice(prev => ({ ...prev, starterModelId: st.modelId }))}
          >
            <strong>{st.name}</strong>
            <small>{st.traction.toUpperCase()} · {st.speedKmh} km/h · {st.seats} seats</small>
          </button>
        ))}
      </div>

      {starterRef && (
        <div style={{ marginTop: 10 }}>
          <ModelArtwork key={choice.starterModelId} reference={starterRef} name={choice.starterModelId} onVisualReady={artManifest ? onStarterVisualReady : undefined} />
        </div>
      )}
    </section>
  );

  return (
    <PrivateArtManifestContext.Provider value={artManifest}>
      {bootError && (
        <main className="rf">
          <p className="rf-error" role="alert">
            {bootError}
          </p>
        </main>
      )}
      <RailwayGuestShell
        session={scenario?.session}
        privatePlay
        mapComponent={RailwayMapScreen}
        heroImageUrl="./branding/splash.webp"
        privateSetupPanel={setupPanel}
        onPreparePrivateStart={prepareStart}
        onPrivateEntryReady={onEntryReady}
        {...pwa}
      />
    </PrivateArtManifestContext.Provider>
  );
}

export function mountPrivatePlay(onStage: PrivateStartupProps['onStage'], onReady: PrivateStartupProps['onReady'], onError: PrivateStartupProps['onError']) {
  createRoot(document.getElementById('root')!, {
    onUncaughtError(error, info) {
      console.error(error, info);
      onError(error);
    },
  }).render(<PrivatePlayApp onStage={onStage} onReady={onReady} onError={onError} />);
}
