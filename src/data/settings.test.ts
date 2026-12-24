import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  SETTINGS_SCHEMA_VERSION,
  parseSettings,
  serializeSettings,
  storedSchemaVersion,
} from './settings';
import example from './user-settings.example.json';

describe('DEFAULT_SETTINGS', () => {
  it('is the light theme at Auto size, with no matchup yet', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      schemaVersion: 2,
      theme: 'light',
      size: 'auto',
      lastPlayerGod: null,
      lastOpponentGod: null,
      lastFootprintState: 'default',
      pinsByOpponentGod: {},
    });
    expect(SETTINGS_SCHEMA_VERSION).toBe(2);
  });
});

describe('parseSettings', () => {
  it('falls back to defaults for invalid JSON', () => {
    expect(parseSettings('not json at all')).toEqual(DEFAULT_SETTINGS);
  });

  it('falls back to defaults for a non-object payload', () => {
    expect(parseSettings('42')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('null')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('["zeus", "set"]')).toEqual(DEFAULT_SETTINGS);
  });

  it('starts fresh for a schema version newer than this build understands', () => {
    const fromTheFuture = JSON.stringify({
      schemaVersion: SETTINGS_SCHEMA_VERSION + 1,
      theme: 'dark',
      size: 150,
      lastPlayerGod: 'zeus',
      lastOpponentGod: 'set',
      lastFootprintState: 'expanded',
      pinsByOpponentGod: { set: ['eg_axeman'] },
    });
    expect(parseSettings(fromTheFuture)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(JSON.stringify({ schemaVersion: 99 }))).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps a valid version 2 file as it is', () => {
    const settings = parseSettings(
      JSON.stringify({
        schemaVersion: 2,
        theme: 'system',
        size: 175,
        lastPlayerGod: 'zeus',
        lastOpponentGod: 'set',
        lastFootprintState: 'expanded',
        pinsByOpponentGod: {},
      }),
    );
    expect(settings).toEqual({
      schemaVersion: 2,
      theme: 'system',
      size: 175,
      lastPlayerGod: 'zeus',
      lastOpponentGod: 'set',
      lastFootprintState: 'expanded',
      pinsByOpponentGod: {},
    });
  });

  it('accepts every theme and every offered size', () => {
    for (const theme of ['light', 'dark', 'system'] as const) {
      expect(parseSettings(JSON.stringify({ schemaVersion: 2, theme })).theme).toBe(theme);
    }
    for (const size of ['auto', 100, 125, 150, 175, 200] as const) {
      expect(parseSettings(JSON.stringify({ schemaVersion: 2, size })).size).toBe(size);
    }
  });

  it('repairs an unknown theme or size to its default', () => {
    for (const theme of ['blue', 'Dark', 1, null]) {
      expect(parseSettings(JSON.stringify({ schemaVersion: 2, theme })).theme).toBe('light');
    }
    for (const size of [110, 50, 300, '125', 'huge', null, 1.25]) {
      expect(parseSettings(JSON.stringify({ schemaVersion: 2, size })).size).toBe('auto');
    }
  });

  it('repairs unknown god ids and an invalid footprint', () => {
    const settings = parseSettings(
      JSON.stringify({
        schemaVersion: 2,
        lastPlayerGod: 'ozymandias',
        lastOpponentGod: 42,
        lastFootprintState: 'gigantic',
        pinsByOpponentGod: {},
      }),
    );
    expect(settings.lastPlayerGod).toBeNull();
    expect(settings.lastOpponentGod).toBeNull();
    expect(settings.lastFootprintState).toBe('default');
  });

  it('keeps one bad value from costing the rest of the file', () => {
    const settings = parseSettings(
      JSON.stringify({
        schemaVersion: 2,
        theme: 'dark',
        size: 'enormous',
        lastPlayerGod: 'zeus',
        lastOpponentGod: 'nobody',
        lastFootprintState: 'collapsed',
        pinsByOpponentGod: { set: ['eg_axeman'] },
      }),
    );
    expect(settings).toEqual({
      schemaVersion: 2,
      theme: 'dark',
      size: 'auto',
      lastPlayerGod: 'zeus',
      lastOpponentGod: null,
      lastFootprintState: 'collapsed',
      pinsByOpponentGod: { set: ['eg_axeman'] },
    });
  });

  it('keeps per-opponent pins and ignores the _comment key', () => {
    const settings = parseSettings(
      JSON.stringify({
        schemaVersion: 2,
        lastPlayerGod: null,
        lastOpponentGod: null,
        lastFootprintState: 'default',
        pinsByOpponentGod: {
          _comment: 'documentation, ignored at runtime',
          set: ['eg_axeman', 'eg_spearman', 'eg_war_elephant'],
          notagod: ['x'],
        },
      }),
    );
    expect(settings.pinsByOpponentGod).toEqual({
      set: ['eg_axeman', 'eg_spearman', 'eg_war_elephant'],
    });
  });
});

describe('migrating a version 1 file (app 1.0)', () => {
  // Exactly what app 1.0 writes: JSON.stringify(settings, null, 2) + newline.
  const v1 = (settings: object) => `${JSON.stringify(settings, null, 2)}\n`;

  it('keeps the last gods and footprint, and adds the new settings at their defaults', () => {
    const migrated = parseSettings(
      v1({
        schemaVersion: 1,
        lastPlayerGod: 'freyr',
        lastOpponentGod: 'susanoo',
        lastFootprintState: 'default',
        pinsByOpponentGod: {},
      }),
    );
    expect(migrated).toEqual({
      schemaVersion: 2,
      theme: 'light',
      size: 'auto',
      lastPlayerGod: 'freyr',
      lastOpponentGod: 'susanoo',
      lastFootprintState: 'default',
      pinsByOpponentGod: {},
    });
  });

  it('keeps every per-opponent pin list, in order', () => {
    const pins = {
      set: ['eg_war_elephant', 'eg_axeman', 'eg_spearman'],
      zeus: ['gr_hippeus', 'gr_hoplite'],
      susanoo: ['jp_yumi_archer'],
    };
    const migrated = parseSettings(
      v1({
        schemaVersion: 1,
        lastPlayerGod: 'zeus',
        lastOpponentGod: 'set',
        lastFootprintState: 'expanded',
        pinsByOpponentGod: pins,
      }),
    );
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.lastPlayerGod).toBe('zeus');
    expect(migrated.lastOpponentGod).toBe('set');
    expect(migrated.lastFootprintState).toBe('expanded');
    expect(migrated.pinsByOpponentGod).toEqual(pins);
    expect(Object.keys(migrated.pinsByOpponentGod)).toEqual(['set', 'zeus', 'susanoo']);
  });

  it('keeps each of the three footprints', () => {
    for (const footprint of ['collapsed', 'default', 'expanded'] as const) {
      const migrated = parseSettings(
        v1({
          schemaVersion: 1,
          lastPlayerGod: 'ra',
          lastOpponentGod: 'odin',
          lastFootprintState: footprint,
          pinsByOpponentGod: {},
        }),
      );
      expect(migrated.lastFootprintState).toBe(footprint);
    }
  });

  it('still repairs what was already wrong in the old file', () => {
    const migrated = parseSettings(
      v1({
        schemaVersion: 1,
        lastPlayerGod: 'ozymandias',
        lastOpponentGod: 'set',
        lastFootprintState: 'gigantic',
        pinsByOpponentGod: { notagod: ['x'], set: ['eg_axeman'] },
      }),
    );
    expect(migrated).toEqual({
      schemaVersion: 2,
      theme: 'light',
      size: 'auto',
      lastPlayerGod: null,
      lastOpponentGod: 'set',
      lastFootprintState: 'default',
      pinsByOpponentGod: { set: ['eg_axeman'] },
    });
  });

  it('reads a file with no usable version as the oldest format', () => {
    const settings = parseSettings(
      JSON.stringify({ lastPlayerGod: 'zeus', lastOpponentGod: 'set', lastFootprintState: 'expanded' }),
    );
    expect(settings.schemaVersion).toBe(2);
    expect(settings.lastPlayerGod).toBe('zeus');
    expect(settings.lastOpponentGod).toBe('set');
    expect(settings.lastFootprintState).toBe('expanded');
    expect(parseSettings(JSON.stringify({ schemaVersion: 'one', lastPlayerGod: 'ra' })).lastPlayerGod).toBe('ra');
  });

  it('produces a file that parses back to the same settings', () => {
    const migrated = parseSettings(
      v1({
        schemaVersion: 1,
        lastPlayerGod: 'freyr',
        lastOpponentGod: 'susanoo',
        lastFootprintState: 'collapsed',
        pinsByOpponentGod: { susanoo: ['jp_yumi_archer'] },
      }),
    );
    const written = serializeSettings(migrated);
    expect(storedSchemaVersion(written)).toBe(2);
    expect(parseSettings(written)).toEqual(migrated);
  });
});

describe('storedSchemaVersion', () => {
  it('reports the version a file claims', () => {
    expect(storedSchemaVersion('{"schemaVersion": 1}')).toBe(1);
    expect(storedSchemaVersion('{"schemaVersion": 2}')).toBe(2);
    expect(storedSchemaVersion('{"schemaVersion": 7}')).toBe(7);
  });

  it('treats a missing or unusable version as the oldest', () => {
    expect(storedSchemaVersion('{}')).toBe(1);
    expect(storedSchemaVersion('{"schemaVersion": "2"}')).toBe(1);
    expect(storedSchemaVersion('{"schemaVersion": 0}')).toBe(1);
    expect(storedSchemaVersion('{"schemaVersion": 1.5}')).toBe(1);
  });

  it('is null when the text is not a settings object', () => {
    expect(storedSchemaVersion('not json')).toBeNull();
    expect(storedSchemaVersion('42')).toBeNull();
    expect(storedSchemaVersion('[]')).toBeNull();
  });
});

describe('serializeSettings', () => {
  it('writes pretty-printed JSON that round-trips', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      theme: 'dark' as const,
      size: 150 as const,
      lastPlayerGod: 'zeus',
      lastOpponentGod: 'set',
      pinsByOpponentGod: { set: ['eg_axeman'] },
    };
    const text = serializeSettings(settings);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "theme": "dark",\n');
    expect(parseSettings(text)).toEqual(settings);
  });
});

describe('user-settings.example.json', () => {
  it('is a valid file in the current schema', () => {
    expect(example.schemaVersion).toBe(SETTINGS_SCHEMA_VERSION);
    const settings = parseSettings(JSON.stringify(example));
    expect(settings.theme).toBe(example.theme);
    expect(settings.size).toBe(example.size);
    expect(settings.lastPlayerGod).toBe(example.lastPlayerGod);
    expect(settings.lastOpponentGod).toBe(example.lastOpponentGod);
    expect(settings.lastFootprintState).toBe(example.lastFootprintState);
    // The `_comment` keys are documentation and do not survive parsing.
    expect(settings.pinsByOpponentGod).toEqual({ set: example.pinsByOpponentGod.set });
  });
});
