import { Enter } from '../../motion/Enter';
import s from './SetupPage.module.css';

export function SetupPage() {
  return (
    <section className={s.setup}>
      <Enter i={0}>
        <h1>先准备三个小工具</h1>
      </Enter>
      <Enter i={1}>
        <p>
          它们和你电脑上已装的版本互不影响，只放在 <b>%LOCALAPPDATA%\dlp-studio\bin</b>。下载后会和 GitHub Release 公布的 SHA256 比对。
        </p>
      </Enter>
    </section>
  );
}
