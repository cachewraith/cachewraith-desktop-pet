import { PetAnimationPreview } from '../../features/pet-library/components/PetAnimationPreview';
import { getManifest } from '../../features/pet-library/services/pet-asset-loader';
import { DEFAULT_PET_ID } from '../../features/pet-library/types/pet-library.types';
import { usePlatformInfo } from '../../services/platform/platform';
import { PixelIcon } from '../ui/PixelIcon';
import { Panel, SectionHeader } from './SettingsUi';

const STACK = ['Tauri 2', 'Rust', 'React', 'TypeScript', 'Vite', 'PixiJS', 'XState', 'SQLite'];

export function AboutSection() {
  const ghost = getManifest(DEFAULT_PET_ID);
  const platform = usePlatformInfo();
  return (
    <section aria-labelledby="about-heading">
      <SectionHeader id="about-heading" path="about" title="About" />

      <div className="about-card">
        <div className="pet-stage pet-stage-sm" aria-hidden="true">
          {ghost && <PetAnimationPreview manifest={ghost} animation="happy" playing scale={3} />}
        </div>
        <div>
          <p className="about-name">CacheWraith</p>
          <p className="about-version">v{__APP_VERSION__}</p>
          <p className="section-intro">A small, friendly ghost that lives on your desktop.</p>
        </div>
      </div>

      <Panel title="Controls" icon="cursor">
        <dl className="key-list">
          <dt>
            <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd>
          </dt>
          <dd>Show or hide the pet</dd>
          <dt>Drag</dt>
          <dd>Move the pet; its spot is remembered</dd>
          <dt>Double-click</dt>
          <dd>Open chat</dd>
          <dt>Right-click</dt>
          <dd>Quick actions menu</dd>
          <dt>
            <code>cachewraith --toggle</code>
          </dt>
          <dd>
            Show or hide from a terminal or a compositor keybind (also --show, --hide, --settings,
            --reset-position)
          </dd>
        </dl>
      </Panel>

      <Panel title="Privacy" icon="lock">
        <p className="prose">
          Everything CacheWraith knows (stats, conversations, settings) is stored locally on this
          computer. Nothing is sent anywhere unless you enable AI chat; then your messages go to
          OpenAI using your own API key, which stays in the {platform.keystore} and is never bundled
          with the app.
        </p>
        <p className="prose">
          Update checks ask GitHub for the latest release when Settings opens (turn this off under
          General → Updates). No personal data is sent; updates are signed and verified before they
          are installed.
        </p>
      </Panel>

      <Panel title="Built with" icon="chip">
        <ul className="tag-list">
          {STACK.map((item) => (
            <li key={item}>
              <PixelIcon name="plus" size={9} />
              {item}
            </li>
          ))}
        </ul>
      </Panel>
    </section>
  );
}
