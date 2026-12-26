/*
From Uiverse.io by Praashoo7 - https://uiverse.io/Praashoo7/lucky-hound-44
MIT License, Copyright (c) Praashoo7 (Prashant)
*/

import styles from './orbital-loader.module.css';

const BALL_DELAY_CLASSES = [
  '',
  styles.ball1,
  styles.ball2,
  styles.ball3,
  styles.ball4,
  styles.ball5,
  styles.ball6,
  styles.ball7,
  styles.ball8,
];

export function OrbitalLoader({
  label,
  size = 10,
}: {
  label?: string;
  size?: number;
}) {
  const graphic = (
    <div className={styles.wrapper} style={{ fontSize: `${size}px` }} aria-hidden="true">
      <div className={styles.stage}>
        <div className={styles.loaders}>
          {Array.from({ length: 10 }, (_, idx) => (
            <div key={idx} className={styles.loader} />
          ))}
        </div>
        <div className={styles.loadersB}>
          {BALL_DELAY_CLASSES.map((delayClass, idx) => (
            <div key={idx} className={styles.loaderA}>
              <div className={delayClass ? `${styles.ball} ${delayClass}` : styles.ball} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  if (!label) return graphic;

  return (
    <div className={styles.statusStack} role="status">
      {graphic}
      <p className={styles.statusLabel}>{label}</p>
    </div>
  );
}
