/// <reference types="youtube" />
// The platform's music player. It plays the YouTube playlist set at /admin
// through a hidden YouTube player, and the player's own buttons, track
// name and progress bar (in src/layouts/Platform.astro) drive it.
//
// YouTube is only loaded when someone first presses a button, so nobody
// talks to YouTube unless they want music. It uses youtube-nocookie.com.
// The player element is kept across page changes (transition:persist),
// so this runs once and the music carries on.

// what YouTube's player API script adds to the page
declare global {
  interface Window {
    YT?: typeof YT;
    onYouTubeIframeAPIReady?: () => void;
  }
}
export {};

const PLAY_ICON = 'M2 0V22L20 11Z';
const PAUSE_ICON = 'M1 0H8V22H1ZM12 0H19V22H12Z';

const root = document.querySelector<HTMLElement>('.player[data-playlist]');
const playlist = root?.dataset.playlist;

if (root && playlist && !root.dataset.ready) {
  root.dataset.ready = 'true';

  const track = root.querySelector<HTMLElement>('.player-track')!;
  const artist = root.querySelector<HTMLElement>('.player-artist')!;
  const bar = root.querySelector<HTMLElement>('.player-bar span')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-player="toggle"]')!;
  const icon = toggle.querySelector('path')!;
  const mount = root.querySelector<HTMLElement>('.player-youtube > div')!;

  let player: YT.Player | null = null;
  let loading: Promise<YT.Player> | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;

  // load YouTube's player API once, then make the hidden player
  function load(): Promise<YT.Player> {
    loading ??= new Promise((resolve) => {
      const create = () => {
        const yt = new YT.Player(mount, {
          host: 'https://www.youtube-nocookie.com',
          width: 1,
          height: 1,
          playerVars: { listType: 'playlist', list: playlist, controls: 0, playsinline: 1 },
          events: {
            onReady: () => {
              player = yt;
              resolve(yt);
            },
            onStateChange: () => update(),
            // a song that can't be played here (removed, or not allowed in
            // other sites): skip it
            onError: () => yt.nextVideo(),
          },
        });
      };
      if (window.YT?.Player) return create();
      window.onYouTubeIframeAPIReady = create;
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      document.head.append(script);
    });
    return loading;
  }

  // show the current song, play/pause icon and progress
  function update() {
    if (!player) return;
    const playing = player.getPlayerState() === YT.PlayerState.PLAYING;
    icon.setAttribute('d', playing ? PAUSE_ICON : PLAY_ICON);
    toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');

    const data = player.getVideoData();
    if (data?.title) {
      track.textContent = data.title;
      artist.textContent = data.author.replace(/ - Topic$/, '');
    }

    const duration = player.getDuration();
    bar.style.width = duration ? `${Math.min(100, (player.getCurrentTime() / duration) * 100)}%` : '0%';

    clearInterval(ticker);
    if (playing) ticker = setInterval(update, 500);
  }

  root.addEventListener('click', async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-player]');
    if (!button) return;
    const starting = !player;
    if (starting) artist.textContent = 'Loading…';
    const yt = await load();
    switch (button.dataset.player) {
      case 'toggle':
        if (yt.getPlayerState() === YT.PlayerState.PLAYING) yt.pauseVideo();
        else yt.playVideo();
        break;
      case 'prev':
        // like most players: back to the start, or the previous song if
        // we're already near the start
        if (yt.getCurrentTime() > 3) yt.seekTo(0, true);
        else yt.previousVideo();
        break;
      case 'next':
        yt.nextVideo();
        break;
    }
    if (starting && button.dataset.player !== 'toggle') yt.playVideo();
  });
}
