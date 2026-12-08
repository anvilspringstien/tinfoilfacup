"""Fail-closed boundary for the explicitly reviewed CCA-02 correction only."""
import argparse
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'updater/patch_clubfinder_competition_logic.py'
OLD = r'''function canonicalClubKey(name){
  return String(name||'').toLowerCase()
    .replace(/&/g,' and ')
    .replace(/\b(association football club|football club)\b/g,' ')
    .replace(/\b(fc|afc|cfc)\b/g,' ')
    .replace(/[^a-z0-9]+/g,' ')
    .trim().replace(/\s+/g,' ');
}'''
NEW = r'''function canonicalClubKey(name){
  const key=String(name||'').toLowerCase()
    .replace(/&/g,' and ')
    .replace(/\b(association football club|football club)\b/g,' ')
    .replace(/\b(fc|afc|cfc)\b/g,' ')
    .replace(/[^a-z0-9]+/g,' ')
    .trim().replace(/\s+/g,' ');
  // CCA-02: 2026-27 FA draw abbreviation, evidenced by the Second Round
  // Notts County result and Third Round Crewe Alexandra v Notts C slot.
  return LIVE_COMPETITION_DATA?.season==='2026-27'&&key==='notts c'?'notts county':key;
}'''


def prove(original, proposed, source_before, source_after, competition_before, competition_after):
    if competition_before != competition_after:
        raise ValueError('Competition data changed')
    if source_before.count(OLD) != 1 or source_after != source_before.replace(OLD, NEW, 1):
        raise ValueError('Governed source exceeds reviewed CCA-02 change')
    if original.count(OLD) != 1 or proposed != original.replace(OLD, NEW, 1):
        raise ValueError('Public runtime exceeds exact reviewed CCA-02 change')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', required=True)
    args = parser.parse_args()
    base = subprocess.check_output(['git', 'merge-base', args.base, 'HEAD'], cwd=ROOT, text=True).strip()
    def prior(path):
        return subprocess.check_output(['git', 'show', base + ':' + path], cwd=ROOT)
    def current(path):
        return (ROOT / path).read_bytes()
    prove(prior('clubfinder.html').decode(), current('clubfinder.html').decode(),
          prior(SOURCE).decode(), current(SOURCE).decode(),
          prior('competition.json'), current('competition.json'))
    print('CCA-02 exact reviewed competition logic boundary: PASS')


if __name__ == '__main__':
    main()
