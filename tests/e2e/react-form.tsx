import { useState } from 'react';
import { createRoot } from 'react-dom/client';

// Fully controlled inputs: the DOM value only sticks if React sees real input/change events.
function Form() {
  const [state, setState] = useState({ firstName: '', email: '', country: '', relocate: '', newsletter: false });
  const set = (key: string, value: string | boolean) => setState((s) => ({ ...s, [key]: value }));

  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <h1>React application</h1>
      <label htmlFor="fn">First name</label>
      <input id="fn" name="firstName" value={state.firstName} onChange={(e) => set('firstName', e.target.value)} />
      <label htmlFor="em">Email</label>
      <input id="em" type="email" name="email" value={state.email} onChange={(e) => set('email', e.target.value)} />
      <label htmlFor="ct">Country</label>
      <select id="ct" name="country" value={state.country} onChange={(e) => set('country', e.target.value)}>
        <option value="">Select</option>
        <option value="us">United States</option>
        <option value="in">India</option>
      </select>
      <fieldset>
        <legend>Are you willing to relocate?</legend>
        {['yes', 'no'].map((v) => (
          <label key={v}>
            <input type="radio" name="relocate" value={v} checked={state.relocate === v} onChange={() => set('relocate', v)} /> {v === 'yes' ? 'Yes' : 'No'}
          </label>
        ))}
      </fieldset>
      <label>
        <input type="checkbox" name="newsletter" checked={state.newsletter} onChange={(e) => set('newsletter', e.target.checked)} /> Send me job alerts
      </label>
      <pre id="state">{JSON.stringify(state)}</pre>
    </form>
  );
}

createRoot(document.getElementById('root')!).render(<Form />);
