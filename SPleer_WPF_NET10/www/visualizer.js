/**
 * Визуализация аудио на экране Now Playing.
 * Стиль берётся из атрибута data-visualizer тега <html>: 'threads' (по умолчанию) или 'off'.
 */
function initVisualizer() {
    const LINES = 9;
    const BANDS = 48;
    const FETCH_MS = 33; // как часто спрашивать спектр у C#

    const root = document.documentElement;
    const screen = document.getElementById('now-playing');
    const canvas = document.getElementById('now-playing__visualizer');
    const cover = document.getElementById('now-playing__cover');
    const volumeSlider = document.getElementById('player__volume-slider');
    const ctx = canvas.getContext('2d');

    let target = new Array(BANDS).fill(0);
    const levels = new Array(BANDS).fill(0);
    let frame = null;
    let lastFetch = 0;
    let fetching = false;
    let time = 0;
    let previous = 0;

    // Стили
    const renderers = {
        threads: drawThreads,
		bars: drawBars,
		wave: drawWave,
		ring: drawRing
    };

    /**
     * Запрашивает у C# текущие уровни частотных полос.
     * @async
     */
    async function fetchSpectrum() {
        fetching = true;
        try {
            target = JSON.parse(await bridge.GetSpectrumJson());
        } catch (e) {
            console.error('Ошибка визуализации:', e);
        } finally {
            fetching = false;
        }
    }

    /**
     * Готовит canvas (размер, очистка, цвета) и вызывает выбранный стиль.
     */
    function draw() {
        const ratio = window.devicePixelRatio || 1;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;

        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }

        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, width, height);

        // Цвета берутся из CSS: по краям один, в центре другой
        const style = getComputedStyle(canvas);
        const edge = style.getPropertyValue('--viz-edge').trim();
        const gradient = ctx.createLinearGradient(0, 0, width, 0);
        gradient.addColorStop(0, edge);
        gradient.addColorStop(0.5, style.getPropertyValue('--viz-center').trim());
        gradient.addColorStop(1, edge);

        ctx.strokeStyle = gradient;
        ctx.fillStyle = gradient;
        ctx.globalAlpha = 1;

        const render = renderers[root.dataset.visualizer] || drawThreads;
        render(width, height);
    }

    /**
     * Стиль 'Нити': в покое одна прямая, под музыку линии расходятся в середине.
     * @param {number} width - Ширина области рисования.
     * @param {number} height - Высота области рисования.
     */
    function drawThreads(width, height) {
        const middle = height / 2;
        // Корень, чтобы на тихой громкости нити не замирали
        const reach = Math.min(height * 0.5, 400) * Math.sqrt(volumeSlider.value / 100);

        ctx.lineWidth = 2;

        for (let k = 0; k < LINES; k++) {
            const offset = (k - (LINES - 1) / 2) / ((LINES - 1) / 2); // от -1 до 1
            const band = levels[(k * 5) % 32];

            ctx.globalAlpha = 1 - Math.abs(offset) * 0.65;
            ctx.beginPath();
            ctx.moveTo(0, middle);

            for (let x = 4; x < width; x += 4) {
                const p = x / width;
                const envelope = Math.sin(Math.PI * p) ** 2; // чем выше степень, тем уже 'вздутие'
                const spread = offset * band * reach;
                const wave = Math.sin(p * 12 + time * 3 + k) * band * reach * 0.25;
                ctx.lineTo(x, middle + envelope * (spread + wave));
            }

            ctx.lineTo(width, middle);
            ctx.stroke();
        }
    }

	/**
	 * Стиль 'Столбики': басы в середине, высокие по краям, в покое ряд точек.
	 * @param {number} width - Ширина области рисования.
	 * @param {number} height - Высота области рисования.
	 */
	function drawBars(width, height) {
		const middle = height / 2;
		const reach = Math.min(height * 0.5, 400) * Math.sqrt(volumeSlider.value / 100);
		const step = width / 64;

		ctx.lineWidth = Math.min(6, step * 0.45);
		ctx.lineCap = 'round';

		for (let k = 0; k < 64; k++) {
			const i = k < 32 ? 31 - k : k - 32;
			const x = (k + 0.5) * step;
			const bass = Math.max(0, 1 - i / 10); // 1 в центре, 0 начиная с i = 10
			const other = levels[8 + (k * 7) % 16];
			const variation = 1 + bass * ((other - 0.5) * 0.4 + Math.sin(time * 6 + k * 2.3) * 0.15);
			const source = i === 0 ? Math.max(levels[0], levels[1]) : levels[i]; // центр не ниже соседней полосы
        	const level = Math.pow(source, 1 + bass) * (1 + bass * 0.4) * variation;
			const half = Math.min(level, 1) * reach * 0.9 + 0.5;

			ctx.globalAlpha = 1 - (i / 31) * 0.55;
			ctx.beginPath();
			ctx.moveTo(x, middle - half);
			ctx.lineTo(x, middle + half);
			ctx.stroke();
		}
	}

	/**
	 * Стиль 'Волна': переплетающиеся ленты из тонких линий.
	 * @param {number} width - Ширина области рисования.
	 * @param {number} height - Высота области рисования.
	 */
	function drawWave(width, height) {
		const middle = height / 2;
		const reach = Math.min(height * 0.5, 400) * Math.sqrt(volumeSlider.value / 100);
		const bands = [2, 7, 13, 22]; // у каждой ленты своя частота
		const strands = 14;           // линий в одной ленте

		ctx.lineWidth = 1;

		for (let r = 0; r < bands.length; r++) {
			const level = levels[bands[r]] * 0.75 + levels[2] * 0.25;
			const amp = level * reach * (0.8 + r * 0.1) * 1.8;
			const freq = 7 + r * 3.5;    // больше разница в длине волн
        	const speed = 1.2 + r * 0.6; // и в скорости

			for (let s = 0; s < strands; s++) {
				const t = s / (strands - 1); // положение линии внутри ленты
				ctx.globalAlpha = s === 0 || s === strands - 1 ? 0.8 : 0.22; // яркие края
				ctx.beginPath();

				for (let x = 0; x <= width + 4; x += 4) {
					const p = Math.min(x / width, 1);
					const envelope = Math.sin(Math.PI * p) * (0.65 + 0.35 * Math.sin(p * 5 - time + r * 2));
					const wave = Math.sin(p * freq + time * speed + r * Math.PI / 2 + t * 1.3) * 0.7
                    	+ Math.sin(p * freq * 2.1 - time * speed * 1.4 + r * 3 + t * 2.8) * 0.3;
                	const shift = (r - 1.5) * amp * 0.25; // разводит ленты по высоте
                	ctx.lineTo(x, middle + envelope * (wave * amp * (1 - t * 0.3) + shift));
				}

				ctx.stroke();
			}
		}
	}

	/**
     * Стиль 'Кольцо': лучи вокруг круглой обложки, половины зеркальны.
     * @param {number} width - Ширина области рисования.
     * @param {number} height - Высота области рисования.
     */
    function drawRing(width, height) {
        // offset* не учитывают наклон параллакса, поэтому кольцо не дрожит
        const cx = cover.offsetLeft + cover.offsetWidth / 2;
        const cy = cover.offsetTop + cover.offsetHeight / 2;
        const radius = cover.offsetWidth / 2 + 14;
        // Лучи не должны выходить за края экрана
        const maxLength = Math.max(0, Math.min(90, cx - radius, cy - radius, height - cy - radius));
        const volume = Math.sqrt(volumeSlider.value / 100);
        const rays = BANDS * 2;

        // Свой градиент по ширине кольца, а не всего экрана
        const style = getComputedStyle(canvas);
        const gradient = ctx.createRadialGradient(cx, cy, radius, cx, cy, radius + Math.max(1, maxLength * 0.5));
        gradient.addColorStop(0, style.getPropertyValue('--viz-edge').trim());
        gradient.addColorStop(1, style.getPropertyValue('--viz-center').trim());

        ctx.save();
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();

        for (let i = 0; i < rays; i++) {
            const band = i < BANDS ? i : rays - 1 - i;
            const angle = (i + 0.5) / rays * Math.PI * 2 - Math.PI / 2; // начало вверху
            const length = 2 + levels[band] * maxLength * volume;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);

            ctx.moveTo(cx + cos * radius, cy + sin * radius);
            ctx.lineTo(cx + cos * (radius + length), cy + sin * (radius + length));
        }

        ctx.stroke();
        ctx.restore();
    }

    /**
     * Один кадр анимации: запрашивает спектр, сглаживает уровни и перерисовывает.
     * @param {number} now - Время кадра в миллисекундах, передаётся из requestAnimationFrame.
     */
    function loop(now) {
        const delta = Math.min(0.05, (now - previous) / 1000);
        previous = now;
        time += delta;

        if (!fetching && now - lastFetch >= FETCH_MS) {
            lastFetch = now;
            fetchSpectrum();
        }

        // Вверх быстро, вниз плавно
        for (let i = 0; i < BANDS; i++) {
            const speed = target[i] > levels[i] ? 25 : 7;
            levels[i] += (target[i] - levels[i]) * (1 - Math.exp(-speed * delta));
        }

        draw();
        frame = requestAnimationFrame(loop);
    }

    /**
     * Запускает анимацию, когда открыт Now Playing и визуализация включена, иначе останавливает.
     */
    function update() {
        const enabled = root.dataset.visualizer !== 'off';
        const active = enabled && screen.classList.contains('visible');

        if (active && frame === null) {
            previous = performance.now();
            frame = requestAnimationFrame(loop);
        } else if (!active && frame !== null) {
            cancelAnimationFrame(frame);
            frame = null;
        }

        if (!enabled) canvas.width = canvas.width;
    }

    // Следим за открытием экрана и за сменой настройки
    const observer = new MutationObserver(update);
    observer.observe(screen, { attributes: true, attributeFilter: ['class'] });
    observer.observe(root, { attributes: true, attributeFilter: ['data-visualizer'] });

    update();
}

initVisualizer();