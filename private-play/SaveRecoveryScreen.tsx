import { useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { GuestSession } from '../src/rail/guest';
import { exportRailwayRecovery } from '../src/rail/guest/recovery-export';
import { encodeRecoveryFile, readRecoveryFile } from '../src/rail/persistence/import';
import { CompanyHeader } from './CompanySetupScreen';

export function SaveRecoveryScreen({ session, needsRecovery, message, onReturn, onSwitchSavedCompany, switchError }: {
  session: GuestSession | null;
  needsRecovery: boolean;
  message?: string;
  onReturn: () => void;
  onSwitchSavedCompany?: () => void;
  switchError?: string;
}) {
  const lock = useRef(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');

  async function run(action: (active: GuestSession) => Promise<void>) {
    if (!session || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(session); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { lock.current = false; setBusy(false); }
  }
  function restore(file?: File) {
    if (!file) return;
    void run(async active => {
      const parsed = await readRecoveryFile(file);
      const cursor = await active.store.recoveryCursor();
      await (parsed.kind === 'checkpoint'
        ? active.store.recoverCheckpoint(cursor, parsed.value)
        : active.store.recover(cursor, parsed.value));
      onReturn();
    });
  }

  return <main className="rc-create" aria-label="Save and recovery" aria-busy={busy}>
    <CompanyHeader/>
    <section className="rc-recovery">
      <ShieldCheck aria-hidden="true"/>
      <h1>{needsRecovery ? 'Recover local save' : 'Save and recovery'}</h1>
      <p>{message ?? 'Your existing company is stored on this installation.'} No save has been reset.</p>
      {session && <>
        {needsRecovery && <button type="button" disabled={busy} onClick={()=>void run(async active=>{
          await active.store.recover(await active.store.recoveryCursor());
          onReturn();
        })}>Recover latest mirror</button>}
        <button type="button" disabled={busy} onClick={()=>void run(async active=>{
          await exportRailwayRecovery(encodeRecoveryFile(await active.store.exportCheckpoint()));
          setNotice('Matching recovery file prepared.');
        })}>Export recovery file</button>
        <label className="rc-recovery-upload">Restore matching recovery file
          <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
            const file=e.currentTarget.files?.[0];e.currentTarget.value='';restore(file);
          }}/>
        </label>
        <p>Recovery files work only on the same installation with a matching authenticated save.</p>
      </>}
      {busy&&<p role="status">Checking the saved company…</p>}
      {error&&<p role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      {onSwitchSavedCompany&&<button type="button" disabled={busy} onClick={onSwitchSavedCompany}>Open other saved company</button>}
      {switchError&&<p role="alert">{switchError}</p>}
      <button type="button" disabled={busy} onClick={onReturn}>{needsRecovery?'Retry opening saved company':'Return to game'}</button>
    </section>
  </main>;
}
