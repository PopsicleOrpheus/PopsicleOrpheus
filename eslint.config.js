import i18next from "eslint-plugin-i18next";
import tsParser from "@typescript-eslint/parser";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    plugins: {
      i18next,
      "react-hooks": reactHooks,
    },
    rules: {
      // Hooks called in the same order every render, and effects that list
      // what they read (a stale value in an effect was behind several bugs).
      "react-hooks/rules-of-hooks": "error",
      // Catch text in JSX that should be translated
      "i18next/no-literal-string": [
        "error",
        {
          markupOnly: true, // Only check JSX content, not all strings
          ignoreAttribute: [
            "className",
            "style",
            "type",
            "id",
            "name",
            "key",
            "data-*",
            "aria-*",
          ], // Ignore common non-translatable attributes
        },
      ],
    },
  },
  {
    // Our own code (Handy's is left as it comes).
    files: ["src/popsicle/**/*.{ts,tsx}"],
    rules: {
      "react-hooks/exhaustive-deps": "warn",
    },
  },
];
