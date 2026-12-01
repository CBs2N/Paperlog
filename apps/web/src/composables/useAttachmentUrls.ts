import { onBeforeUnmount, watch, type Ref } from 'vue';
import { getPlatform } from '@/stores/platform';

/**
 * 把渲染出的 HTML 中 `src="attachment:<id>"` 的图片替换为可加载的 blob URL。
 *
 * 服务端与本地只保存加密附件字节，图片无法直接以 attachment: 协议加载，
 * 因此渲染前需解密并生成一次性 blob URL。
 *
 * @param htmlRef   承载 HTML 的 ref（渲染函数读取它）
 * @param resolver  提供 HTML 字符串的函数
 */
export function useAttachmentUrls(
  htmlRef: Ref<string>,
  resolver: () => string,
): void {
  let disposed = false;
  const revoked: string[] = [];

  async function resolve(): Promise<void> {
    const html = resolver();
    if (!html.includes('attachment:')) {
      htmlRef.value = html;
      return;
    }
    const ids = new Set<string>();
    for (const match of html.matchAll(/data-attachment-id="([^"]+)"/g)) {
      const id = match[1];
      if (id) ids.add(id);
    }
    if (!ids.size) {
      htmlRef.value = html;
      return;
    }

    const platform = await getPlatform();
    const replacements = new Map<string, string>();
    for (const id of ids) {
      if (disposed) return;
      try {
        const url = await platform.getAttachmentUrl(id, false);
        replacements.set(id, url);
        revoked.push(url);
      } catch {
        // 附件缺失或解密失败时保留原样，交由界面显示占位。
      }
    }
    if (disposed) return;
    let output = html;
    for (const [id, url] of replacements) {
      output = output
        .replaceAll(`src="attachment:${id}"`, `src="${url}"`)
        .replaceAll(`src='attachment:${id}'`, `src="${url}"`);
    }
    htmlRef.value = output;
  }

  const stop = watch(
    () => resolver(),
    () => {
      void resolve();
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    disposed = true;
    stop();
  });
}
