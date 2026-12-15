/**
 * 番号付き画像を使うアイコンボタンの表示とアクセシビリティを設定する。
 */
/** 番号付き操作アイコンの表示。イベントや選択状態は呼出元で管理する。 */
export function makeControlIcon(number: number): HTMLImageElement {
    const image = document.createElement("img");
    image.src = new URL(`../plane/images/buttons/No.${number}.png`, location.href).href;
    image.alt = "";
    image.draggable = false;
    image.className = "control-icon";
    // 元画像の外周2pxに描かれた枠だけを表示から除外する。
    if ([8, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35].includes(number)) {
        image.classList.add("control-icon-framed");
    }
    return image;
}

/**
 * 番号付き画像をボタンへ設定し、操作説明をtitleとaria-labelへ反映する。
 */
export function setButtonIcon(button: HTMLElement, number: number, description: string): HTMLImageElement {
    button.classList.add("icon-button");
    button.title = description;
    button.setAttribute("aria-label", description);
    const image = makeControlIcon(number);
    button.replaceChildren(image);
    return image;
}
