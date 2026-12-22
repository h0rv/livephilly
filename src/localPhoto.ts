// File objects are lazy. Keep handles to all levels but decode only visible tiles.
export async function choosePhotoFolder(): Promise<Map<string, File>> {
  const dialog = document.createElement("dialog");
  dialog.innerHTML = `<h2>Open the saved city</h2><p>Choose the data/photo folder. Files stay on this device.</p>
    <input type="file" webkitdirectory multiple><p role="status"></p><a href="./">Use the online map instead</a>`;
  document.body.append(dialog);
  dialog.addEventListener("cancel", e => e.preventDefault());
  dialog.showModal();
  const input = dialog.querySelector("input")!;
  const result = await new Promise<Map<string, File>>(resolve => {
    input.onchange = () => {
      const files = new Map<string, File>();
      for (const file of Array.from(input.files ?? [])) {
        const path = file.webkitRelativePath.split("/").slice(1).join("/");
        if (/^(city\.json|ground\.bin|roads\.bin|city\/[0-7]+-\d+\.bin)$/.test(path)) files.set(path, file);
      }
      if (["city.json", "ground.bin", "roads.bin"].every(name => files.has(name))) resolve(files);
      else dialog.querySelector("[role=status]")!.textContent = "Choose the folder containing city.json, ground.bin and roads.bin.";
    };
  });
  dialog.close(); dialog.remove();
  return result;
}

export async function withFileUrl(file: File, load: (url: string) => Promise<void>) {
  const url = URL.createObjectURL(file);
  try { await load(url); } finally { URL.revokeObjectURL(url); }
}
