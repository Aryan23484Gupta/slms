import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';

/**
 * Keeps the focused text field visible above the on-screen keyboard.
 *
 * On Android (edge-to-edge) the window is not resized when the keyboard opens, so a
 * ScrollView never learns that its bottom part is hidden. This hook measures how much of
 * the scroll view the keyboard covers, adds that much space at the end of the content,
 * and scrolls the focused field (reported by TextField through the context) into view.
 */
export const KeyboardScrollContext = createContext(null);

/** Text fields call this on focus; it is a no-op outside a keyboard-aware scroll view. */
export function useKeyboardScroll() {
  return useContext(KeyboardScrollContext);
}

const MARGIN = 24;

function keyboardTop(e) {
  const end = e?.endCoordinates;
  if (!end) return null;
  if (typeof end.screenY === 'number' && end.screenY > 0) return end.screenY;
  if (typeof end.height === 'number') return Dimensions.get('screen').height - end.height;
  return null;
}

function hostNode(node) {
  return node?.getNativeScrollRef?.() || node;
}

/**
 * @param {object} options
 * @param {boolean} [options.addSpace=true] add room at the end of the content for the keyboard
 *   (turn off when a KeyboardAvoidingView already moves the scroll view up, e.g. in a Sheet)
 * @param {number} [options.delay] ms to wait after the keyboard opens before measuring
 * @param {object|function} [options.forwardRef] another ref to receive the scroll view
 */
export function useKeyboardAwareScroll({ addSpace = true, delay = Platform.OS === 'ios' ? 60 : 120, forwardRef } = {}) {
  const scrollNode = useRef(null);
  const offset = useRef(0);
  const kbTop = useRef(null);
  const focused = useRef(null);
  const timer = useRef(null);
  const [bottomSpace, setBottomSpace] = useState(0);

  const setScrollRef = useCallback(
    (node) => {
      scrollNode.current = node;
      if (typeof forwardRef === 'function') forwardRef(node);
      else if (forwardRef) forwardRef.current = node;
    },
    [forwardRef]
  );

  const scrollToY = (y) => {
    const node = scrollNode.current;
    if (!node) return;
    const target = Math.max(0, y);
    if (node.scrollToOffset) node.scrollToOffset({ offset: target, animated: true });
    else node.scrollTo?.({ y: target, animated: true });
  };

  const reveal = useCallback(() => {
    const input = focused.current?.current;
    const scroll = hostNode(scrollNode.current);
    const top = kbTop.current;
    if (!input?.measureInWindow || !scroll?.measureInWindow || top == null) return;
    if (input.isFocused && !input.isFocused()) return;
    scroll.measureInWindow((sx, sy, sw, sh) => {
      input.measureInWindow((ix, iy, iw, ih) => {
        const visibleTop = sy;
        const visibleBottom = Math.min(sy + sh, top);
        const visible = visibleBottom - visibleTop;
        if (visible <= 0) return;
        if (iy + ih + MARGIN > visibleBottom && ih + 2 * MARGIN <= visible) {
          scrollToY(offset.current + (iy + ih + MARGIN - visibleBottom));
        } else if (iy - MARGIN < visibleTop || iy + MARGIN > visibleBottom) {
          scrollToY(offset.current + (iy - visibleTop - MARGIN));
        }
      });
    });
  }, []);

  const schedule = useCallback(
    (ms = delay) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(reveal, ms);
    },
    [delay, reveal]
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e) => {
      const top = keyboardTop(e);
      if (top == null) return;
      kbTop.current = top;
      const scroll = hostNode(scrollNode.current);
      if (addSpace && scroll?.measureInWindow) {
        scroll.measureInWindow((sx, sy, sw, sh) => {
          setBottomSpace(Math.max(0, Math.round(sy + sh - top)));
          if (focused.current) schedule(Platform.OS === 'ios' ? 300 : delay);
        });
      } else if (focused.current) {
        schedule(Platform.OS === 'ios' ? 300 : delay);
      }
    };
    const onHide = () => {
      kbTop.current = null;
      clearTimeout(timer.current);
      if (addSpace) setBottomSpace(0);
    };
    const subs = [Keyboard.addListener(showEvent, onShow), Keyboard.addListener(hideEvent, onHide)];
    return () => {
      subs.forEach((s) => s.remove());
      clearTimeout(timer.current);
    };
  }, [addSpace, delay, schedule]);

  const context = useMemo(
    () => ({
      onFieldFocus(inputRef) {
        focused.current = inputRef;
        // Keyboard already open (moving between fields): scroll now. Otherwise the show event does it.
        if (kbTop.current != null) schedule(60);
      },
      onFieldBlur(inputRef) {
        if (focused.current === inputRef) focused.current = null;
      },
    }),
    [schedule]
  );

  const onScroll = useCallback((e) => {
    offset.current = e.nativeEvent.contentOffset.y;
  }, []);

  return { scrollRef: setScrollRef, onScroll, scrollEventThrottle: 16, bottomSpace, context };
}
