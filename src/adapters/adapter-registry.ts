import type { ATSAdapter, PageContext } from '../core/adapter';
import { GenericAdapter } from './generic/generic-adapter';

type AdapterFactory = (context: PageContext) => ATSAdapter;

/** Platform adapters are tried in registration order; the generic adapter is the guaranteed fallback. */
export class AdapterRegistry {
  private readonly factories: Array<{ id: string; matches: (context: PageContext) => boolean; create: AdapterFactory }> = [];

  register(id: string, matches: (context: PageContext) => boolean, create: AdapterFactory): this {
    this.factories.push({ id, matches, create });
    return this;
  }

  resolve(context: PageContext): ATSAdapter {
    const hit = this.factories.find((f) => f.matches(context));
    return hit ? hit.create(context) : new GenericAdapter(context);
  }
}

export const adapterRegistry = new AdapterRegistry();
