const wave = document.getElementById("wave");
for (let i = 0; i < 95; i++) {
  const bar = document.createElement("i");
  bar.style.height = (6 + Math.abs(Math.sin(i * 32.2) * Math.cos(i * .36)) * 46) + "%";
  bar.style.animationDelay = -i * .147 + "s";
  wave.append(bar);
}

const discord = document.getElementById("discord");
const label = discord.querySelector("span");
const handle = label.textContent;
let restore;
discord.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(handle);
    label.textContent = "コピーしました";
    clearTimeout(restore);
    restore = setTimeout(() => { label.textContent = handle; }, 1400);
  } catch {
    window.prompt("Discord ID", handle);
  }
});
