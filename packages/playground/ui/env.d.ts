declare module "virtual:sound-playground/catalog" {
  /** Every sound file of the project: what it exports, or why it could not be loaded. */
  export const files: readonly {
    readonly file: string;
    readonly source: string;
    readonly module?: Readonly<Record<string, unknown>>;
    readonly error?: string;
  }[];
  export const info: {
    readonly title: string;
    readonly mode: "dev" | "static" | "node";
    readonly folder: string;
    readonly sampleRate: number;
  };
}
