import type { ExtraApp, ProjectConfig } from "@better-t-stack/types";
import { TaggedError } from "better-result";

import type { ResolvedShadcnTheme } from "./shadcn/resolve";
import type { ShadcnRegistryClient } from "./shadcn/types";

export interface VirtualFile {
  type: "file";
  path: string;
  name: string;
  content: string;
  extension: string;
  sourcePath?: string; // Original template path for binary files
}

export interface VirtualDirectory {
  type: "directory";
  path: string;
  name: string;
  children: VirtualNode[];
}

export type VirtualNode = VirtualFile | VirtualDirectory;

export interface VirtualFileTree {
  root: VirtualDirectory;
  fileCount: number;
  directoryCount: number;
  config: ProjectConfig;
  /** Notes about the generated project to show the user, such as extra apps left out of deploy. */
  warnings?: string[];
}

export interface GeneratorOptions {
  config: ProjectConfig;
  templateBasePath?: string;
  templates?: Map<string, string>;
  /** CLI version string for bts.jsonc */
  version?: string;
  /** Injectable registry client; defaults to the HTTP client when omitted. */
  registry?: ShadcnRegistryClient;
  /** Pre-resolved shadcn theme; skips registry resolution when provided. */
  shadcn?: ResolvedShadcnTheme;
  /** Apps after the first of each kind, added to the project under apps/<name>. */
  extraApps?: ExtraApp[];
}

/**
 * Error class for template generation failures
 */
export class GeneratorError extends TaggedError("GeneratorError")<{
  message: string;
  phase?: string;
  cause?: unknown;
}> {}
