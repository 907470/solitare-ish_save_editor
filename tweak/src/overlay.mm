// Floating button + editor panel (UIKit). Talks to the game only through model.hpp.
#import <UIKit/UIKit.h>
#include <climits>
#include <cstdlib>
#include <string>
#include <vector>
#include "model.hpp"

using model::Row;

struct Item { Row row; int rootIdx; std::vector<std::string> path; std::string section; };

static UIWindow* activeWindow() {
  UIWindow* w = nil;
  if (@available(iOS 13.0, *)) {
    for (UIScene* s in [UIApplication sharedApplication].connectedScenes) {
      if (![s isKindOfClass:[UIWindowScene class]]) continue;
      for (UIWindow* c in ((UIWindowScene*)s).windows) if (c.isKeyWindow) { w = c; break; }
      if (w) break;
    }
    if (!w) for (UIScene* s in [UIApplication sharedApplication].connectedScenes)
      if ([s isKindOfClass:[UIWindowScene class]] && ((UIWindowScene*)s).windows.firstObject) { w = ((UIWindowScene*)s).windows.firstObject; break; }
  }
  if (!w) { w = [UIApplication sharedApplication].windows.firstObject; }
  return w;
}
static bool nodeFor(int rootIdx, const std::vector<std::string>& p, model::Node& n, std::string& err) {
  return model::resolvePath(model::roots()[rootIdx], p, n, &err);
}
static UIViewController* topVC() {
  UIViewController* v = activeWindow().rootViewController;
  while (v.presentedViewController) v = v.presentedViewController;
  return v;
}

@interface SXPanel : UIView <UITableViewDataSource, UITableViewDelegate>
@property (nonatomic, copy) NSString* status;
@end

@implementation SXPanel {
  UITableView* _table; UILabel* _title; UIButton* _back; UISegmentedControl* _seg;
  std::vector<Item> _items; int _mode; int _browseRoot; std::vector<std::string> _path; NSString* _msg;
}

static const char* kQuickGame[] = { "Cash", "DrawCount", "PlayCount", "ReRollCount", "FreeReRolls", "BossesDefeated",
                                    "StackBonusMultiplier", "MatchBonusMultiplier", "XpGivenThisGame", nullptr };
static const char* kQuickSave[] = { "xpPoints", "rankNumber", "totalWins", "levelsPlayed", "runsPlayed", nullptr };

- (instancetype)initWithFrame:(CGRect)f {
  if ((self = [super initWithFrame:f])) {
    self.backgroundColor = [UIColor colorWithWhite:0.08 alpha:0.96];
    self.layer.cornerRadius = 14; self.clipsToBounds = YES;
    _seg = [[UISegmentedControl alloc] initWithItems:@[@"Quick", @"Browse", @"Tools"]];
    _seg.selectedSegmentIndex = 0; _mode = 0; _browseRoot = -1;
    [_seg addTarget:self action:@selector(modeChanged) forControlEvents:UIControlEventValueChanged];
    _back = [UIButton buttonWithType:UIButtonTypeSystem]; [_back setTitle:@"‹ Back" forState:UIControlStateNormal];
    [_back addTarget:self action:@selector(goBack) forControlEvents:UIControlEventTouchUpInside];
    _title = [UILabel new]; _title.textColor = [UIColor lightGrayColor]; _title.font = [UIFont monospacedSystemFontOfSize:11 weight:UIFontWeightRegular];
    _title.lineBreakMode = NSLineBreakByTruncatingHead;
    _table = [[UITableView alloc] initWithFrame:CGRectZero style:UITableViewStylePlain];
    _table.dataSource = self; _table.delegate = self; _table.backgroundColor = [UIColor clearColor];
    _table.separatorColor = [UIColor colorWithWhite:0.25 alpha:1];
    for (UIView* v in @[_seg, _back, _title, _table]) [self addSubview:v];
    [self reload];
  }
  return self;
}

- (void)layoutSubviews {
  [super layoutSubviews];
  CGFloat w = self.bounds.size.width;
  _seg.frame = CGRectMake(10, 10, w - 20, 30);
  _back.frame = CGRectMake(6, 44, 64, 28);
  _title.frame = CGRectMake(72, 44, w - 82, 28);
  _table.frame = CGRectMake(0, 76, w, self.bounds.size.height - 76);
}

- (void)modeChanged { _mode = (int)_seg.selectedSegmentIndex; _browseRoot = -1; _path.clear(); _msg = nil; [self reload]; }
- (void)goBack {
  if (_mode != 1) return;
  if (!_path.empty()) _path.pop_back(); else _browseRoot = -1;
  [self reload];
}

// ---- data ----
- (void)addQuick:(const char* const*)names root:(int)ri step:(const char*)step section:(const char*)sec {
  model::Node n; std::string err; std::vector<std::string> p; p.push_back(step);
  if (!nodeFor(ri, p, n, err)) { _msg = [NSString stringWithUTF8String:err.c_str()]; return; }
  std::vector<Row> rs = model::rows(n);
  for (const char* const* nm = names; *nm; nm++)
    for (Row& r : rs) if (r.name == *nm) { _items.push_back({r, ri, p, sec}); break; }
}
- (void)reload {
  _items.clear(); _msg = nil;
  std::string err;
  if (_mode == 0) {
    _title.text = @"live values";
    [self addQuick:kQuickGame root:0 step:"gameState" section:"This run"];
    [self addQuick:kQuickSave root:1 step:"saveData" section:"Profile"];
  } else if (_mode == 1) {
    if (_browseRoot < 0) _title.text = @"pick a starting point";
    else {
      std::string t = model::roots()[_browseRoot].label; for (auto& s : _path) t += " › " + s; _title.text = [NSString stringWithUTF8String:t.c_str()];
      model::Node n;
      if (nodeFor(_browseRoot, _path, n, err)) { for (Row& r : model::rows(n)) _items.push_back({r, _browseRoot, _path, ""}); }
      else _msg = [NSString stringWithUTF8String:err.c_str()];
    }
  } else { _title.text = @"tools"; }
  _back.hidden = !(_mode == 1 && _browseRoot >= 0);
  [_table reloadData];
}

// ---- table ----
- (NSInteger)tableView:(UITableView*)tv numberOfRowsInSection:(NSInteger)s {
  if (_mode == 2) return 3;
  if (_mode == 1 && _browseRoot < 0) return (NSInteger)model::roots().size();
  return (NSInteger)_items.size() + (_msg ? 1 : 0);
}
- (UITableViewCell*)tableView:(UITableView*)tv cellForRowAtIndexPath:(NSIndexPath*)ip {
  UITableViewCell* c = [tv dequeueReusableCellWithIdentifier:@"c"];
  if (!c) { c = [[UITableViewCell alloc] initWithStyle:UITableViewCellStyleValue1 reuseIdentifier:@"c"];
    c.backgroundColor = [UIColor clearColor]; c.textLabel.textColor = [UIColor whiteColor];
    c.textLabel.font = [UIFont systemFontOfSize:14]; c.detailTextLabel.font = [UIFont monospacedSystemFontOfSize:13 weight:UIFontWeightRegular]; }
  c.accessoryType = UITableViewCellAccessoryNone; c.detailTextLabel.textColor = [UIColor colorWithRed:0.5 green:0.9 blue:0.7 alpha:1];
  if (_mode == 2) {
    NSArray* t = @[@"Refresh", @"Export class dump (share)", @"Status"];
    c.textLabel.text = t[ip.row]; c.detailTextLabel.text = @"";
    if (ip.row == 2) c.detailTextLabel.text = self.status ?: @"ok";
    return c;
  }
  if (_mode == 1 && _browseRoot < 0) {
    c.textLabel.text = [NSString stringWithUTF8String:model::roots()[ip.row].label]; c.detailTextLabel.text = @""; c.accessoryType = UITableViewCellAccessoryDisclosureIndicator; return c;
  }
  if (_msg && (size_t)ip.row == _items.size()) { c.textLabel.text = _msg; c.detailTextLabel.text = @""; return c; }
  const Item& it = _items[ip.row];
  NSString* sec = it.section.empty() ? @"" : [NSString stringWithFormat:@"%s · ", it.section.c_str()];
  c.textLabel.text = [NSString stringWithFormat:@"%@%s", _mode == 0 ? sec : @"", it.row.name.c_str()];
  c.detailTextLabel.text = [NSString stringWithUTF8String:it.row.text.c_str()];
  if (it.row.drill) c.accessoryType = UITableViewCellAccessoryDisclosureIndicator;
  else if (!it.row.editable) c.detailTextLabel.textColor = [UIColor grayColor];
  return c;
}

- (void)tableView:(UITableView*)tv didSelectRowAtIndexPath:(NSIndexPath*)ip {
  [tv deselectRowAtIndexPath:ip animated:YES];
  if (_mode == 2) {
    if (ip.row == 0) [self reload];
    else if (ip.row == 1) [self exportDump];
    return;
  }
  if (_mode == 1 && _browseRoot < 0) { _browseRoot = (int)ip.row; _path.clear(); [self reload]; return; }
  if ((size_t)ip.row >= _items.size()) return;
  Item it = _items[ip.row];
  if (it.row.editable) { [self editItem:it]; return; }
  if (it.row.drill && _mode == 1) { _path.push_back(it.row.step); [self reload]; }
  else if (it.row.drill) { _mode = 1; _seg.selectedSegmentIndex = 1; _browseRoot = it.rootIdx; _path = it.path; _path.push_back(it.row.step); [self reload]; }
}

// Re-resolve the row right before touching memory so we never write through a stale pointer.
static bool freshRow(const Item& it, Row& out, model::Node& n) {
  std::string err;
  if (!nodeFor(it.rootIdx, it.path, n, err)) return false;
  for (Row& r : model::rows(n)) if (r.step == it.row.step) { out = r; return true; }
  return false;
}

- (void)editItem:(Item)it {
  Row cur; model::Node n;
  if (!freshRow(it, cur, n)) { [self toast:@"That value is no longer available. Refreshing."]; [self reload]; return; }
  UIAlertController* a = [UIAlertController alertControllerWithTitle:[NSString stringWithUTF8String:cur.name.c_str()]
      message:[NSString stringWithFormat:@"%s", cur.type.c_str()] preferredStyle:UIAlertControllerStyleAlert];
  std::string shown = cur.text; if (cur.kind == model::KString && shown.size() >= 2) shown = shown.substr(1, shown.size() - 2);
  [a addTextFieldWithConfigurationHandler:^(UITextField* tf) {
    tf.text = [NSString stringWithUTF8String:shown.c_str()];
    tf.keyboardType = (cur.kind == model::KString) ? UIKeyboardTypeDefault : UIKeyboardTypeNumbersAndPunctuation;
    tf.clearButtonMode = UITextFieldViewModeWhileEditing; }];
  __weak SXPanel* ws = self;
  [a addAction:[UIAlertAction actionWithTitle:@"Cancel" style:UIAlertActionStyleCancel handler:nil]];
  [a addAction:[UIAlertAction actionWithTitle:@"Set" style:UIAlertActionStyleDefault handler:^(UIAlertAction*) {
    [ws applyText:((UITextField*)a.textFields.firstObject).text toItem:it]; }]];
  [topVC() presentViewController:a animated:YES completion:nil];
}

- (void)applyText:(NSString*)text toItem:(Item)it {
  Row r; model::Node n; std::string err;
  if (!freshRow(it, r, n)) { [self toast:@"Value moved. Refreshing."]; [self reload]; return; }
  std::string s = text.UTF8String ?: "";
  bool done = false;
  // Prefer the game's own setters for these so its UI/events update (signature is verified before calling).
  if (it.rootIdx == 0 && it.path.size() == 1 && it.path[0] == "gameState" && (r.name == "Cash" || r.name == "DrawCount")) {
    char* end = nullptr; long v = strtol(s.c_str(), &end, 10);
    if (end != s.c_str() && !*end && v >= INT_MIN && v <= INT_MAX) {
      std::string e2;
      done = model::callSetInt("Cards.Game", "GameStateExtensions", r.name == "Cash" ? "SetCash" : "SetDrawCount", n.ptr, "GameState", (int)v, &e2);
    }
  }
  if (!done && !model::setValue(r, s, &err)) { [self toast:[NSString stringWithFormat:@"Not changed: %s", err.c_str()]]; return; }
  [self reload];
}

- (void)toast:(NSString*)m {
  UIAlertController* a = [UIAlertController alertControllerWithTitle:nil message:m preferredStyle:UIAlertControllerStyleAlert];
  [a addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:nil]];
  [topVC() presentViewController:a animated:YES completion:nil];
}

- (void)exportDump {
  std::string d = model::dumpClasses("Cards");
  NSString* path = [NSTemporaryDirectory() stringByAppendingPathComponent:@"solitaireish_dump.txt"];
  NSData* data = [NSData dataWithBytes:d.data() length:d.size()];
  if (![data writeToFile:path atomically:YES]) { [self toast:@"Couldn't write the dump."]; return; }
  UIActivityViewController* av = [[UIActivityViewController alloc] initWithActivityItems:@[[NSURL fileURLWithPath:path]] applicationActivities:nil];
  av.popoverPresentationController.sourceView = self;
  [topVC() presentViewController:av animated:YES completion:nil];
}
@end

// ---- floating button ----
@interface SXOverlay : NSObject
+ (void)installWithStatus:(NSString*)status failed:(BOOL)failed;
@end

static UIButton* gButton; static SXPanel* gPanel;

@implementation SXOverlay
+ (void)installWithStatus:(NSString*)status failed:(BOOL)failed {
  if (gButton) return;
  UIWindow* w = activeWindow(); if (!w) return;
  gButton = [UIButton buttonWithType:UIButtonTypeSystem];
  gButton.frame = CGRectMake(w.bounds.size.width - 56, 120, 44, 44);
  gButton.backgroundColor = failed ? [UIColor colorWithRed:0.7 green:0.1 blue:0.1 alpha:0.9] : [UIColor colorWithWhite:0.1 alpha:0.85];
  gButton.layer.cornerRadius = 22; [gButton setTitle:@"⚙︎" forState:UIControlStateNormal];
  [gButton setTitleColor:[UIColor whiteColor] forState:UIControlStateNormal]; gButton.titleLabel.font = [UIFont systemFontOfSize:22];
  [gButton addTarget:self action:@selector(toggle) forControlEvents:UIControlEventTouchUpInside];
  UIPanGestureRecognizer* pan = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(drag:)];
  [gButton addGestureRecognizer:pan];
  [w addSubview:gButton];
  CGFloat pw = MIN(w.bounds.size.width - 20, 420), ph = MIN(w.bounds.size.height * 0.62, 520);
  gPanel = [[SXPanel alloc] initWithFrame:CGRectMake((w.bounds.size.width - pw) / 2, 60, pw, ph)];
  gPanel.status = status; gPanel.hidden = YES; [w addSubview:gPanel];
  if (failed) { gPanel.hidden = NO; }
}
+ (void)toggle { gPanel.hidden = !gPanel.hidden; if (!gPanel.hidden) { [gPanel.superview bringSubviewToFront:gPanel]; [gPanel reload]; } [gButton.superview bringSubviewToFront:gButton]; }
+ (void)drag:(UIPanGestureRecognizer*)g {
  CGPoint t = [g translationInView:gButton.superview]; gButton.center = CGPointMake(gButton.center.x + t.x, gButton.center.y + t.y);
  [g setTranslation:CGPointZero inView:gButton.superview];
}
@end

extern "C" void SXInstallOverlay(const char* status, bool failed) {
  [SXOverlay installWithStatus:[NSString stringWithUTF8String:status] failed:failed];
}
