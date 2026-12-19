import { useState, type FormEvent } from 'react';
import { InvalidPassphraseError, MIN_PASSPHRASE_LENGTH, type Vault, type VaultStatus } from '../../../src/storage/vault';
import { Banner, TextField } from './ui';

interface Props {
  vault: Vault;
  status: Exclude<VaultStatus, 'unlocked'>;
  onUnlocked: () => void;
}

export function VaultGate({ vault, status, onUnlocked }: Props) {
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = status === 'uninitialized';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (creating) {
      if (passphrase.length < MIN_PASSPHRASE_LENGTH) return setError(`Use at least ${MIN_PASSPHRASE_LENGTH} characters.`);
      if (passphrase !== confirm) return setError('Passphrases do not match.');
    }
    setBusy(true);
    try {
      await (creating ? vault.create(passphrase) : vault.unlock(passphrase));
      onUnlocked();
    } catch (e) {
      setError(e instanceof InvalidPassphraseError ? 'Wrong passphrase.' : e instanceof Error ? e.message : 'Could not unlock.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="gate stack" onSubmit={submit}>
      <h1>{creating ? 'Protect your profile' : 'Unlock your profile'}</h1>
      <p className="muted">
        {creating
          ? 'Your data is encrypted on this device with a passphrase you choose. It cannot be recovered if you forget it.'
          : 'Enter your passphrase to use your saved profile.'}
      </p>
      <TextField label="Passphrase" type="password" value={passphrase} onChange={setPassphrase} />
      {creating && <TextField label="Confirm passphrase" type="password" value={confirm} onChange={setConfirm} />}
      {error && <Banner kind="error">{error}</Banner>}
      <button className="btn primary" type="submit" disabled={busy || !passphrase}>
        {busy ? 'Working…' : creating ? 'Create vault' : 'Unlock'}
      </button>
      {!creating && (
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm('Forgot passphrase? This permanently erases ALL saved data (profile, answers, resumes, applications, keys) so you can start over. Continue?')) return;
            setBusy(true);
            try {
              await vault.reset();
              setPassphrase('');
              onUnlocked();
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not reset.');
            } finally {
              setBusy(false);
            }
          }}
        >
          Forgot passphrase? Erase all data
        </button>
      )}
    </form>
  );
}
