import { useEffect, useState } from 'react';

const BOS_LOGO_URL =
  'https://lh3.googleusercontent.com/aida/ALJJyrBUJUEd_NP3BoSe9fD3e2Idt22Rjqaj-YhJcqvfAxlbJukIOFJOkh2Jf2v22NW39rRXaZTvhxvHctVqBpCv_zqbrkrzlsLnWDuXytw-6le0JUr1kBlFp1Ls2unoKi_-ngaKk3ya6s_iZAQWUFFYQH2RGYrQ36VfA44u9-pjdUcO2aEe-4Qs7KXmi1PD22nDLtLSllhV4s4apAEAq0DXRHkky9m4DmUNImuScnPm_nX6p5rK-KQ1wiDVcyI';

const PACKAGES = {
  chrome: {
    id: 'chrome',
    tabLabel: 'Google Chrome',
    buildTitle: 'Chrome 120+ Build',
    size: '1.84 MB',
    filename: 'bos-activity-tracker-chrome-v2.4.1.zip',
    buttonLabel: 'Download Chrome (.zip)',
    downloadUrl: '/downloads/bos-activity-tracker-chrome-v2.4.1.zip',
    sha256: '8f4a9c2e1b7d03f6e21a8c4d9b507e3a1f6c8d2e4b9a0f1e3d5c7b8a9e2f4d1c',
  },
  edge: {
    id: 'edge',
    tabLabel: 'Microsoft Edge',
    buildTitle: 'Edge 120+ Build',
    size: '1.86 MB',
    filename: 'bos-activity-tracker-edge-v2.4.1.zip',
    buttonLabel: 'Download Edge (.zip)',
    downloadUrl: '/downloads/bos-activity-tracker-edge-v2.4.1.zip',
    sha256: '3d91b6f4e2a8c07591d4f8a2c6b0e3d7a5f9c1e4b8d2a6f0c3e7b9d1a5f2c8e4',
  },
};

export default function ExtensionDownloadPage({ onDownloadPackage }) {
  const [selectedBrowser, setSelectedBrowser] = useState('chrome');
  const [isShaModalOpen, setIsShaModalOpen] = useState(false);
  const [downloadedPkg, setDownloadedPkg] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const activePkg = PACKAGES[selectedBrowser];

  useEffect(() => {
    if (!isShaModalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsShaModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isShaModalOpen]);

  const handleDownload = (pkg) => {
    setDownloadedPkg(pkg);
    if (typeof onDownloadPackage === 'function') {
      onDownload