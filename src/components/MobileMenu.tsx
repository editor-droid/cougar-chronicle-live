'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X } from 'lucide-react';
import SearchBar from './SearchBar';
import SubscribeModal from './SubscribeModal';

function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    // iOS Safari "Add to Home Screen"
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone) ||
    document.referrer.includes('android-app://')
  );
}

export default function MobileMenu() {
  const [isOpen, setIsOpen] = useState(false);
  const [isPwa, setIsPwa] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setIsPwa(isStandalonePwa());
  }, []);

  // Close the menu when the route changes
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  // Prevent scrolling when menu is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  return (
    <div className="mobile-menu-wrapper">
      <button 
        onClick={() => setIsOpen(true)}
        className="mobile-menu-btn"
        aria-label="Open menu"
      >
        <Menu size={28} color="var(--primary)" />
      </button>

      {isOpen && (
        <div className="mobile-menu-overlay animate-fade-in">
          <div className="mobile-menu-content">
            <div className="mobile-menu-header">
              <span className="font-serif" style={{ fontSize: '1.5rem', color: 'var(--primary)', fontWeight: 700 }}>Menu</span>
              <button 
                onClick={() => setIsOpen(false)}
                className="mobile-menu-close"
                aria-label="Close menu"
              >
                <X size={28} color="var(--primary)" />
              </button>
            </div>

            <div className="mobile-menu-body">
              <div className="mobile-menu-actions">
                <SearchBar />
                <SubscribeModal />
              </div>

              <nav className="mobile-nav-links">
                <Link href="/fight-for-the-family" className="btn btn-primary font-sans nav-essay-contest">Essay Contest</Link>
                <Link href="/news" className="mobile-nav-link font-sans">News</Link>
                <Link href="/opinion" className="mobile-nav-link font-sans">Opinion</Link>
                <Link href="/campus" className="mobile-nav-link font-sans">Campus</Link>
                <Link href="/politics" className="mobile-nav-link font-sans">Politics</Link>
                <Link href="/family" className="mobile-nav-link font-sans">Family</Link>
                <Link href="/faith" className="mobile-nav-link font-sans">Faith</Link>
                <Link href="/sports" className="mobile-nav-link font-sans">Sports</Link>
                <div className="mobile-nav-sub">
                  <Link href="/sports/football" className="mobile-nav-sublink font-sans">Football</Link>
                  <Link href="/sports/mens-basketball" className="mobile-nav-sublink font-sans">Men&apos;s Basketball</Link>
                  <Link href="/sports/womens-basketball" className="mobile-nav-sublink font-sans">Women&apos;s Basketball</Link>
                  <Link href="/sports/womens-soccer" className="mobile-nav-sublink font-sans">Women&apos;s Soccer</Link>
                </div>
                <Link href="/print-edition" className="mobile-nav-link font-sans">Print</Link>
                <Link href="/about" className="mobile-nav-link font-sans">About</Link>
                <Link href="/contact" className="mobile-nav-link font-sans">Contact</Link>
                <Link href="/donate" className="mobile-nav-link font-sans">Donate</Link>
                <Link href="/recruiting" className="mobile-nav-link font-sans">Recruiting</Link>
                {isPwa && (
                  <Link href="/account" className="mobile-nav-link font-sans">Account</Link>
                )}
              </nav>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
