import { Config } from "@remotion/cli/config";

// Rely on Remotion's pinned Chrome Headless Shell (`npx remotion browser ensure`)
// rather than hardcoding system /usr/bin/chromium.
Config.setVideoImageFormat("png");
Config.setOverwriteOutput(true);
Config.setCodec("h264");

// Map TypeScript NodeNext `.js` relative specifiers to `.ts`/`.tsx` inside Webpack.
Config.overrideWebpackConfig((currentConfiguration) => {
  return {
    ...currentConfiguration,
    resolve: {
      ...currentConfiguration.resolve,
      extensionAlias: {
        ...(currentConfiguration.resolve?.extensionAlias ?? {}),
        ".js": [".ts", ".tsx", ".js"],
        ".jsx": [".tsx", ".jsx"],
      },
    },
  };
});
