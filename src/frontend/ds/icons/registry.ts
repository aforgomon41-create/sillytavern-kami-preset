/**
 * 平台图标库（Lucide，ISC 许可）：皮肤在 skin.json 的 icons 里把 emoji 映射到这里的名字（前端契约 6.7）。
 * 只登记精选的一批，按需打包；要新增就在这里加一行（名字用 kebab-case，语义而不是外形）。
 */
import {
  Accessibility, AlertTriangle, ArrowDownToLine, ArrowUpToLine, Ban, Beer, BookMarked, BookOpen, Bot, Brain, BrickWall, Brush, Cat, Check, CheckSquare,
  ChevronLeft, ChevronRight, Clapperboard, ClipboardList, Clock, Compass, Contrast, Copy, Cpu, Crosshair, Database, Dices, Dna, Drama, Edit3, ExternalLink, Eye, EyeOff, Feather, Fish, Flame, Flower2, FolderOpen, FolderPlus, Footprints, Frown, Gamepad2,
  Gem, Ghost, Globe, HandFist, Heart, HeartHandshake, HelpCircle, History, Image as ImageIcon, Images, Info, Languages, Laugh, Layers, Library, Link2, Map as MapIcon, Maximize2, MessageCircle,
  MessagesSquare, Mic, Moon, MoonStar, Mountain, Orbit, Palette, Pen, PenLine, Pin, Play, Plus, Puzzle, RefreshCw, ScrollText, Search, Settings, Shield,
  Shuffle, Skull, SlidersHorizontal, Slice, Smile, Sparkle, Sparkles, Square, Swords, Target, Telescope, Terminal, Theater, Trash2, Undo2, Upload, UserCheck, Video, Volume2, Wand2, Waves, Wrench, X,
  Zap, Lamp, Archive, Download, Users, LetterText, Sword, Rabbit, Squirrel, Bird, CloudRain, Sun, Star, Tv, Music, Hourglass, Lightbulb, Lock, Flag, Glasses
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type IconComponent = LucideIcon;

export const ICONS: Record<string, IconComponent> = {
  accessibility: Accessibility, alert: AlertTriangle, 'section-end': ArrowDownToLine, 'section-start': ArrowUpToLine, ban: Ban, beer: Beer,
  'book-marked': BookMarked, book: BookOpen, bot: Bot, brain: Brain, bricks: BrickWall, brush: Brush, cat: Cat, check: CheckSquare, 'check-mark': Check,
  'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, clapperboard: Clapperboard, list: ClipboardList, clock: Clock, compass: Compass, 'yin-yang': Contrast, copy: Copy, cpu: Cpu, crosshair: Crosshair, database: Database, dice: Dices, dna: Dna, drama: Drama, edit: Edit3, 'external-link': ExternalLink, eye: Eye, 'eye-off': EyeOff, feather: Feather,
  fish: Fish, flame: Flame, flower: Flower2, folder: FolderOpen, 'folder-plus': FolderPlus, footprints: Footprints, frown: Frown, gamepad: Gamepad2, gem: Gem, ghost: Ghost,
  globe: Globe, fist: HandFist, heart: Heart, 'heart-hands': HeartHandshake, help: HelpCircle, history: History, image: ImageIcon, images: Images, info: Info, languages: Languages, laugh: Laugh,
  layers: Layers, library: Library, link: Link2, map: MapIcon, maximize: Maximize2, message: MessageCircle, dialogue: MessagesSquare, moon: Moon, 'moon-star': MoonStar,
  mountain: Mountain, orbit: Orbit, palette: Palette, pen: Pen, 'pen-line': PenLine, pin: Pin, play: Play, plus: Plus, puzzle: Puzzle, refresh: RefreshCw, scroll: ScrollText,
  search: Search, settings: Settings, shield: Shield, shuffle: Shuffle, skull: Skull, sliders: SlidersHorizontal, knife: Slice, smile: Smile,
  sparkle: Sparkle, sparkles: Sparkles, square: Square, swords: Swords, sword: Sword, target: Target, telescope: Telescope, terminal: Terminal, theater: Theater, trash: Trash2, undo: Undo2, upload: Upload, 'user-check': UserCheck, video: Video,
  volume: Volume2, wand: Wand2, archive: Archive, download: Download, waves: Waves, wrench: Wrench, x: X, zap: Zap, lamp: Lamp, users: Users, letters: LetterText, rabbit: Rabbit, squirrel: Squirrel,
  bird: Bird, rain: CloudRain, sun: Sun, star: Star, tv: Tv, music: Music, mic: Mic, hourglass: Hourglass, idea: Lightbulb, lock: Lock, flag: Flag, glasses: Glasses
};

export const ICON_NAMES = Object.keys(ICONS);
