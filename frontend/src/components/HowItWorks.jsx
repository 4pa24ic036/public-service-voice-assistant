import { BookOpenCheck, ExternalLink, MessageSquareText } from 'lucide-react';

const STEP_ICONS = [MessageSquareText, BookOpenCheck, ExternalLink];

export default function HowItWorks({ t }) {
  return (
    <section className="section how" id="how-it-works">
      <div className="container">
        <header className="section__head">
          <span className="eyebrow">{t.how.eyebrow}</span>
          <h2 className="section__title">{t.how.title}</h2>
          <p className="section__subtitle">{t.how.subtitle}</p>
        </header>

        <ol className="how__steps">
          {(t.how.steps || []).map((step, index) => {
            const Icon = STEP_ICONS[index] || MessageSquareText;
            return (
              <li className="how-step" key={index} style={{ '--step-delay': `${index * 110}ms` }}>
                <span className="how-step__num" aria-hidden="true">
                  0{index + 1}
                </span>
                <span className="how-step__icon" aria-hidden="true">
                  <Icon size={24} strokeWidth={1.9} />
                </span>
                <h3 className="how-step__title">{step.title}</h3>
                <p className="how-step__body">{step.body}</p>
                {index < 2 && (
                  <span className="how-step__connector" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
