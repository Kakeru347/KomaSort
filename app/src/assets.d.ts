declare module "*.css";

declare module "*.txt" { const text: string; export default text; }

declare module "*.webp" { const url: string; export default url; }
