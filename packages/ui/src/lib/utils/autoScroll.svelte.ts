const BOTTOM_THRESHOLD = 48;

export class AutoScroll {
	scrollEl = $state<HTMLElement>();
	contentEl = $state<HTMLElement>();
	private pinned = true;
	private lastScrollTop = 0;

	constructor() {
		$effect(() => {
			const scroller = this.scrollEl;
			const content = this.contentEl;
			if (!scroller || !content) return;

			this.pinned = true;
			this.jumpToBottom(scroller);

			const ro = new ResizeObserver(() => {
				if (scroller.scrollHeight <= scroller.clientHeight) {
					this.pinned = true;
				} else if (this.pinned) {
					this.jumpToBottom(scroller);
				}
			});
			ro.observe(scroller);
			ro.observe(content);

			return () => ro.disconnect();
		});
	}

	private jumpToBottom(el: HTMLElement) {
		el.scrollTop = el.scrollHeight;
		this.lastScrollTop = el.scrollTop;
	}

	onscroll = () => {
		if (!this.scrollEl) return;
		const top = this.scrollEl.scrollTop;
		const distance = this.scrollEl.scrollHeight - top - this.scrollEl.clientHeight;
		if (top < this.lastScrollTop && distance > 4) {
			this.pinned = false;
		} else if (distance <= BOTTOM_THRESHOLD) {
			this.pinned = true;
		}
		this.lastScrollTop = top;
	};

	scrollToBottom = (smooth = true) => {
		this.pinned = true;
		if (!this.scrollEl) return;
		this.scrollEl.scrollTo({
			top: this.scrollEl.scrollHeight,
			behavior: smooth ? 'smooth' : 'instant'
		});
		this.lastScrollTop = this.scrollEl.scrollTop;
	};
}
