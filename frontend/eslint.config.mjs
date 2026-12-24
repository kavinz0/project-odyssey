import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  {
    // The 3D layer changes three.js objects in place, once per drawn frame, outside of React's render.
    // That is how React Three Fiber is meant to be used; these compiler rules describe ordinary components.
    files: ["components/scene/**"],
    rules: { "react-hooks/immutability": "off", "react-hooks/globals": "off", "react-hooks/refs": "off" },
  },
  { ignores: [".next/**", ".next-e2e/**", "next-env.d.ts", "test-results/**", "playwright-report/**"] },
];
export default config;
