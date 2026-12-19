export const inlineImage = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/]+=*$/i;
export const localImage = (src: string) =>
  /^qp-img-[a-f0-9]{64}$/.test(src) || inlineImage.test(src);

const picturePattern =
  /!\[([^\]\r\n]*)\]\((qp-img-[a-f0-9]{64}|data:image\/[a-z0-9+.-]+;base64,[a-z0-9+/=]+)\)/gi;

// Keep editor contents readable without changing the Markdown sent to the importer.
export function imageMarkers(value: string) {
  const pictures: { src: string; token: string; alt: string }[] = [];
  const prefix = value.includes('【图') ? '【插图' : '【图';
  const visible = value.replace(picturePattern, (token, alt, src) => {
    pictures.push({ token, src, alt });
    return prefix + pictures.length + '】';
  });
  const expand = (text: string) =>
    text.replace(/【(?:插)?图(\d+)】/g, (s, i) =>
      s.startsWith(prefix) ? (pictures[Number(i) - 1]?.token ?? s) : s,
    );
  return { visible, pictures, expand, prefix };
}

export function imageSummary(value: string) {
  return value.replace(picturePattern, (_, alt) => '〔' + (alt || '题图') + '〕');
}
