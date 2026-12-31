// The one script a phone pastes into Scriptable: settings, this file, the widget.
export function buildWidget(coreSource, widgetSource, code, site) {
  const head = `const CODE = ${JSON.stringify(code)};\nconst SITE = ${JSON.stringify(site)};\n`;
  return widgetSource
    .replace("/* SETTINGS */", () => head)
    .replace("/* CORE */", () => coreSource.replace(/^export /gm, ""));
}
