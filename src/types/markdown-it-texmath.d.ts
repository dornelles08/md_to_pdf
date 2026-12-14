declare module "markdown-it-texmath" {
  interface TexMathOptions {
    engine?: unknown;
    delimiters?: string;
    katexOptions?: Record<string, unknown>;
    [key: string]: unknown;
  }

  declare function texmath(md: unknown, options?: TexMathOptions): unknown;
  export default texmath;
}
