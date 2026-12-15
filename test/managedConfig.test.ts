import { ProtoConfig, SyncStorage } from "../maze-utils/src/config";

interface TestConfig extends SyncStorage {
    userID: string | null;
    disableSkipping: boolean;
    minDuration: number;
    categorySelections: { name: string; option: number }[];
    barTypes: Record<string, { color: string; opacity: string }>;
    skipKeybind: { key: string; shift?: boolean };
}

const defaults: TestConfig = {
    userID: null,
    invidiousInstances: [],
    disableSkipping: false,
    minDuration: 0,
    categorySelections: [{ name: "sponsor", option: 2 }],
    barTypes: {
        sponsor: { color: "#00d400", opacity: "0.7" },
        selfpromo: { color: "#ffff00", opacity: "0.7" }
    },
    skipKeybind: { key: "Enter" }
};

type TestProtoConfig = ProtoConfig<TestConfig, Record<string, unknown>>;

function createConfig(): TestProtoConfig {
    // chrome is undefined under jest, so setupConfig returns before touching storage
    return new ProtoConfig<TestConfig, Record<string, unknown>>(JSON.parse(JSON.stringify(defaults)), {}, () => undefined);
}

function configWithManaged(managed: Record<string, unknown>): TestProtoConfig {
    const config = createConfig();
    config.managedConfig = managed;
    config.applyManagedDefaults();
    return config;
}

describe("Managed config", () => {
    it("Leaves defaults untouched without managed storage", () => {
        const config = configWithManaged({});

        expect(config.syncDefaults).toEqual(defaults);
        expect(config.isManaged()).toBe(false);
    });

    it("Replaces scalars and arrays", () => {
        const categorySelections = [{ name: "sponsor", option: 2 }, { name: "selfpromo", option: 2 }];
        const config = configWithManaged({ disableSkipping: true, minDuration: 2, categorySelections });

        expect(config.syncDefaults.disableSkipping).toBe(true);
        expect(config.syncDefaults.minDuration).toBe(2);
        expect(config.syncDefaults.categorySelections).toEqual(categorySelections);
        expect(config.isManaged()).toBe(true);
        expect([...config.managedSyncKeys].sort()).toEqual(["categorySelections", "disableSkipping", "minDuration"]);
    });

    it("Merges nested objects so partial values keep the other defaults", () => {
        const config = configWithManaged({
            barTypes: {
                sponsor: { color: "#ff0000" },
                custom: { color: "#0000ff", opacity: "1" }
            },
            skipKeybind: { shift: true }
        });

        expect(config.syncDefaults.barTypes).toEqual({
            sponsor: { color: "#ff0000", opacity: "0.7" },
            selfpromo: { color: "#ffff00", opacity: "0.7" },
            custom: { color: "#0000ff", opacity: "1" }
        });
        expect(config.syncDefaults.skipKeybind).toEqual({ key: "Enter", shift: true });
    });

    it("Does not manage the userID", () => {
        const config = configWithManaged({ userID: "shared" });

        expect(config.syncDefaults.userID).toBeNull();
        expect(config.isManaged()).toBe(true);
        expect(config.managedSyncKeys.has("userID")).toBe(false);
    });

    it("Resets unmanaged options to the built-in defaults only", () => {
        const config = configWithManaged({ minDuration: 5 });
        const unmanaged = config.getUnmanagedSyncDefaults();

        expect(unmanaged).not.toHaveProperty("minDuration");
        expect(unmanaged.disableSkipping).toBe(false);
        expect(unmanaged.categorySelections).toEqual(defaults.categorySelections);
    });

    it("Does not let in-place edits change the defaults", () => {
        const config = configWithManaged({ categorySelections: [{ name: "sponsor", option: 1 }] });
        config.cachedSyncConfig = {} as TestConfig;
        config.cachedLocalStorage = {};
        config.addDefaults();

        config.cachedSyncConfig.categorySelections.push({ name: "selfpromo", option: 2 });
        config.cachedSyncConfig.barTypes.sponsor.color = "#123456";

        expect(config.syncDefaults.categorySelections).toEqual([{ name: "sponsor", option: 1 }]);
        expect(config.syncDefaults.barTypes.sponsor.color).toBe("#00d400");
    });

    it("Falls back to the default when an option is removed from storage", () => {
        // Created before mocking chrome, so the constructor doesn't load from storage
        const config = configWithManaged({ minDuration: 5 });
        config.cachedSyncConfig = { ...config.syncDefaults, minDuration: 10 };

        let listener: (changes: Record<string, chrome.storage.StorageChange>) => void = () => undefined;
        global.chrome = {
            storage: {
                sync: { onChanged: { addListener: (callback: typeof listener) => { listener = callback; } } },
                local: { onChanged: { addListener: () => undefined } }
            }
        } as unknown as typeof chrome;

        try {
            config.configProxy();

            listener({ minDuration: { oldValue: 10 } });
            expect(config.cachedSyncConfig.minDuration).toBe(5);

            listener({ removedOption: { oldValue: true } });
            expect(config.cachedSyncConfig["removedOption"]).toBeUndefined();
        } finally {
            delete (global as { chrome?: unknown }).chrome;
        }
    });
});
