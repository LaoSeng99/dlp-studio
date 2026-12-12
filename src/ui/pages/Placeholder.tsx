import { Enter } from '../motion/Enter';
import s from './Placeholder.module.css';

/** Stand-in for pages that later phases fill in. */
export function Placeholder({ title, note }: { title: string; note: string }) {
  return (
    <>
      <Enter i={0} className={s.head}>
        <h2>{title}</h2>
      </Enter>
      <Enter i={1} className={`glass ${s.card}`}>
        {note}
      </Enter>
    </>
  );
}
