// The Windows shell reads the icon group from the executable, not the web page.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { NtExecutable, NtExecutableResource, Resource, Data } from "resedit";

export function brandWindows(exe, appDir, version, productName) {
  const svg = readFileSync(join(appDir, "public", "daily.svg"));
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const icons = sizes.map(size => {
    const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
    return Data.RawIconItem.from(png, size, size, 32);
  });
  // Only edit the fresh distribution copy before signing. A vendor signature
  // cannot be carried forward after changing its resources.
  const pe = NtExecutable.from(readFileSync(exe), { ignoreCert: true });
  const resources = NtExecutableResource.from(pe);
  const groups = Resource.IconGroupEntry.fromEntries(resources.entries);
  if (!groups.length) throw Error("找不到 Windows 应用图标组");
  for (const group of groups) {
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
  }
  for (const info of Resource.VersionInfo.fromEntries(resources.entries)) {
    for (const locale of info.getAllLanguagesForStringValues()) {
      info.setStringValues(locale, { ProductName: productName, FileDescription: productName,
        OriginalFilename: "Daily.exe", InternalName: "Daily.exe", CompanyName: productName });
      info.setFileVersion(version, locale.lang);
      info.setProductVersion(version, locale.lang);
    }
    info.outputToResourceEntries(resources.entries);
  }
  resources.outputResource(pe);
  writeFileSync(exe, Buffer.from(pe.generate()));
  const ico = new Data.IconFile();
  ico.icons = icons.map(data => ({ data }));
  writeFileSync(join(appDir, "daily.ico"), Buffer.from(ico.generate()));
}
