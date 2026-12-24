// The pictures of an item large, in Elanor's viewer as the chat shows its own: a sheet of the page, which Back closes.
// One for the whole page: it stays open while Pi Roam draws the item under it anew.

import { ImageViewer } from "@earendil-works/elanor-react";
import { useHost, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { picturesOf } from "./pictures.ts";

const SHEET = "wow-inbox-picture";

/** How much larger a picture's real size is than the size that fits the window. */
function realSize(): number {
	const image = document.querySelector<HTMLImageElement>(
		"[data-wow-inbox-viewer] [data-current] img[width][data-image-viewer-picture]",
	);
	return image && image.offsetWidth > 0 ? Number(image.getAttribute("width")) / image.offsetWidth : 1;
}

/** The viewer reads this at each zoom: up to the real size, or 4 times that for a picture that fits anyway. */
const ZOOM = {
	get max() {
		const real = realSize();
		return real > 1.01 ? real : 4;
	},
};

/** The viewer counts from the size that fits; people read 100% as the real size. */
const percentOf = (percent: number) => `${Math.round(percent / realSize())}%`;

/** The page hold. */
export function PictureViewer() {
	const { t } = useMessages(messages);
	const host = useHost();
	const [{ viewer: handle, closed }] = useState(() => picturesOf(host));
	const sheet = useSheet();
	return (
		<ImageViewer.Root
			handle={handle}
			onOpenChange={(next) => (next ? sheet.open(SHEET, { ended: closed }) : sheet.close())}
			open={sheet.isOpen(SHEET)}
		>
			<ImageViewer.Popup
				data-wow-inbox-viewer=""
				label={(index, count) => t("pictureCount", index + 1, count)}
				zoom={ZOOM}
			>
				<ImageViewer.Picture />
				<ImageViewer.Count>{(index, count) => t("pictureCount", index + 1, count)}</ImageViewer.Count>
				<ImageViewer.Close aria-label={t("pictureClose")} />
				<ImageViewer.Previous aria-label={t("picturePrevious")} />
				<ImageViewer.Next aria-label={t("pictureNext")} />
				<ImageViewer.Zoom aria-label={t("pictureZoom")}>
					<ImageViewer.ZoomOut aria-label={t("pictureSmaller")} />
					<ImageViewer.ZoomLevel>{percentOf}</ImageViewer.ZoomLevel>
					<ImageViewer.ZoomIn aria-label={t("pictureLarger")} />
					<ImageViewer.ZoomReset aria-label={t("pictureFit")} />
				</ImageViewer.Zoom>
			</ImageViewer.Popup>
		</ImageViewer.Root>
	);
}
