import { ResumeManager, DocumentMetaSchema } from '../documents/resume-manager';
import { AnswerSchema, type Answer } from '../profile/answer-library';
import {
  MasterProfileSchema,
  normalizeProfile,
  validateProfile,
  type MasterProfile,
} from '../profile/candidate-profile';
import { nowIso } from '../profile/schema-utils';
import { JobApplicationSchema, type JobApplication } from './application-state';
import { openJobDb, type JobDb } from './database';
import { EncryptedBlobStore, EncryptedStore } from './encrypted-store';
import { ChromeSessionKeyStore, type SessionKeyStore } from './session-key-store';
import { Vault } from './vault';
import { EMPTY_LLM_SETTINGS, type LlmSettings, type ProviderSelection } from '../llm/provider';

const PROFILE_ID = 'master';

export class ProfileValidationError extends Error {
  constructor(readonly issues: Record<string, string>) {
    super('Profile has validation errors.');
    this.name = 'ProfileValidationError';
  }
}

export class ProfileRepository {
  constructor(private readonly store: EncryptedStore<MasterProfile>) {}

  async load(): Promise<MasterProfile> {
    return (await this.store.get(PROFILE_ID)) ?? MasterProfileSchema.parse({});
  }

  /** Normalizes and validates before writing; returns what was actually stored. */
  async save(profile: MasterProfile): Promise<MasterProfile> {
    const clean = normalizeProfile(profile);
    const issues = validateProfile(clean);
    if (Object.keys(issues).length > 0) throw new ProfileValidationError(issues);
    await this.store.put(PROFILE_ID, clean);
    return clean;
  }
}

export class AnswerRepository {
  constructor(private readonly store: EncryptedStore<Answer>) {}

  async list(): Promise<Answer[]> {
    return (await this.store.list()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async save(answer: Answer): Promise<Answer> {
    const next = AnswerSchema.parse({ ...answer, updatedAt: nowIso() });
    await this.store.put(next.id, next);
    return next;
  }

  async delete(id: string): Promise<void> {
    await this.store.delete(id);
  }
}

const OPENAI_KEY_ID = 'openai-api-key';
const AZURE_ID = 'azure-openai';
const LLM_SETTINGS_ID = 'llm-settings';

export class SettingsRepository {
  constructor(private readonly store: EncryptedStore<Record<string, string>>) {}

  async getOpenAiKey(): Promise<string> {
    return (await this.store.get(OPENAI_KEY_ID))?.value ?? '';
  }

  async setOpenAiKey(key: string): Promise<void> {
    if (key) await this.store.put(OPENAI_KEY_ID, { value: key });
    else await this.store.delete(OPENAI_KEY_ID);
  }

  async getAzure(): Promise<{ apiKey: string; region: string }> {
    const rec = await this.store.get(AZURE_ID);
    return { apiKey: rec?.apiKey ?? '', region: rec?.region ?? '' };
  }

  async setAzure(cfg: { apiKey: string; region: string }): Promise<void> {
    if (cfg.apiKey && cfg.region) await this.store.put(AZURE_ID, cfg);
    else await this.store.delete(AZURE_ID);
  }

  async getLlmSettings(): Promise<LlmSettings> {
    const [stored, openAiKey, azure] = await Promise.all([
      this.store.get(LLM_SETTINGS_ID),
      this.getOpenAiKey(),
      this.getAzure(),
    ]);
    return {
      provider: (stored?.provider as ProviderSelection) ?? EMPTY_LLM_SETTINGS.provider,
      openAiKey,
      azure,
      gemini: {
        apiKey: stored?.geminiApiKey ?? '',
        model: stored?.geminiModel ?? EMPTY_LLM_SETTINGS.gemini.model,
      },
      ollama: {
        baseUrl: stored?.ollamaBaseUrl ?? EMPTY_LLM_SETTINGS.ollama.baseUrl,
        model: stored?.ollamaModel ?? EMPTY_LLM_SETTINGS.ollama.model,
      },
    };
  }

  async setLlmSettings(settings: LlmSettings): Promise<void> {
    await Promise.all([
      this.setOpenAiKey(settings.openAiKey.trim()),
      this.setAzure({ apiKey: settings.azure.apiKey.trim(), region: settings.azure.region.trim() }),
    ]);
    await this.store.put(LLM_SETTINGS_ID, {
      provider: settings.provider,
      geminiApiKey: settings.gemini.apiKey.trim(),
      geminiModel: settings.gemini.model.trim() || EMPTY_LLM_SETTINGS.gemini.model,
      ollamaBaseUrl: settings.ollama.baseUrl.trim() || EMPTY_LLM_SETTINGS.ollama.baseUrl,
      ollamaModel: settings.ollama.model.trim(),
    });
  }
}

export interface AppStorageOptions {
  dbName?: string;
  sessionKeyStore?: SessionKeyStore;
  kdfIterations?: number;
}

/** Composition root for everything persisted locally. All personal data goes through the Vault key. */
export class AppStorage {
  readonly vault: Vault;
  readonly profile: ProfileRepository;
  readonly answers: AnswerRepository;
  readonly documents: ResumeManager;
  readonly applications: EncryptedStore<JobApplication>;
  readonly settings: SettingsRepository;

  constructor(readonly db: JobDb, options: AppStorageOptions = {}) {
    this.vault = new Vault(db, options.sessionKeyStore ?? new ChromeSessionKeyStore(), options.kdfIterations);
    this.profile = new ProfileRepository(
      new EncryptedStore(this.vault, db, 'profile', (raw) => MasterProfileSchema.parse(raw)),
    );
    this.answers = new AnswerRepository(
      new EncryptedStore(this.vault, db, 'answers', (raw) => AnswerSchema.parse(raw)),
    );
    this.documents = new ResumeManager(
      new EncryptedStore(this.vault, db, 'documents', (raw) => DocumentMetaSchema.parse(raw)),
      new EncryptedBlobStore(this.vault, db),
    );
    this.applications = new EncryptedStore(this.vault, db, 'applications', (raw) =>
      JobApplicationSchema.parse(raw),
    );
    this.settings = new SettingsRepository(
      new EncryptedStore(this.vault, db, 'settings', (raw) => raw as Record<string, string>),
    );
  }

  static async open(options: AppStorageOptions = {}): Promise<AppStorage> {
    return new AppStorage(await openJobDb(options.dbName), options);
  }
}

let shared: Promise<AppStorage> | null = null;

/** One AppStorage per extension page; the unlocked key is shared across pages via session storage. */
export function getAppStorage(): Promise<AppStorage> {
  shared ??= AppStorage.open();
  return shared;
}
