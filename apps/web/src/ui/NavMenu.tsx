import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router-dom';

export interface NavGroup {
  title: string;
  links: Array<{ to: string; label: string; badge?: ReactNode }>;
}

/** Grouped navigation. On narrow screens it collapses behind a menu button. */
export function NavMenu({ groups }: { groups: NavGroup[] }) {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        className="secondary nav-toggle"
        aria-expanded={open}
        aria-controls="main-nav"
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          // The toggle is outside the nav, so Escape pressed on it must close the menu here.
          if (e.key === 'Escape' && open) {
            setOpen(false);
          }
        }}
      >
        {t('menu')}
      </button>
      <nav
        id="main-nav"
        className={`nav ${open ? 'nav--open' : ''}`}
        aria-label={t('mainNav')}
        onKeyDown={(e) => {
          // On narrow screens the nav is hidden once closed: focus must go back to the toggle or it is lost.
          if (e.key === 'Escape' && open) {
            setOpen(false);
            toggleRef.current?.focus();
          }
        }}
      >
        {groups.map((group) => (
          <div className="nav__group" key={group.title}>
            <div className="nav__title" aria-hidden="true">
              {group.title}
            </div>
            <ul aria-label={group.title}>
              {group.links.map((link) => (
                <li key={link.to}>
                  <NavLink to={link.to} end={link.to === '/'}>
                    <span className="spread">
                      <span>{link.label}</span>
                      {link.badge}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
