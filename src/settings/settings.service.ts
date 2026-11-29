import { Injectable } from '@nestjs/common';
import {
  SETTINGS_DEFAULTS,
  type SettingKey,
  type Settings,
} from './settings.defaults.js';

/**
 * The only way code reads a configurable value (SRS 18). Today it returns the
 * defaults; when the `settings` table arrives with the admin module, only this
 * class changes. It is async already so callers won't have to.
 */
@Injectable()
export class SettingsService {
  get<K extends SettingKey>(key: K): Promise<Settings[K]> {
    // A copy, so a caller changing an array or object can't change the defaults.
    return Promise.resolve(structuredClone(SETTINGS_DEFAULTS[key]));
  }
}
