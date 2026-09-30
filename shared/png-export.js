export const CANVAS_FONT = '"PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

export function wrapCanvasText(context, text, size, maxWidth) {
  context.font = `${size}px ${CANVAS_FONT}`;
  const lines = [];
  let line = "";
  for (const char of text) {
    if (line && context.measureText(line + char).width > maxWidth) {
      lines.push(line);
      line = "";
    }
    line += char;
  }
  if (line) lines.push(line);
  return lines;
}

export async function downloadCanvasPng(canvas, filename) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("图片生成失败，可能超出浏览器尺寸限制，请减少显示人员或需求后重试。");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.replace(/[\\/:*?"<>|]/g, "-");
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
