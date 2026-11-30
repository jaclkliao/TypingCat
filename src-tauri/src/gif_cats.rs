use crate::types::Cat;

fn s(value: &str) -> Option<String> {
    Some(value.to_string())
}

fn base_cat(id: &str, name: &str, emoji: &str, fur_color: &str, eye_color_top: &str) -> Cat {
    Cat {
        id: id.to_string(),
        name: name.to_string(),
        emoji: Some(emoji.to_string()),
        builtin: Some(true),
        fur_color: fur_color.to_string(),
        eye_color_top: eye_color_top.to_string(),
        eye_color_bottom: None,
        pattern: None,
        accent_color: None,
        ear_inner_color: None,
        outline_color: None,
        leg_line_color: None,
        pupil_color: None,
        eye_catchlight: None,
        belly_bib_color: None,
        forehead_bridge_color: None,
        paw_color: None,
        nose_color: None,
        mouth_color: None,
        stripe_color: None,
        tail_tip_color: None,
        blush_color: None,
        whisker_color: None,
        fur_secondary_color: None,
        mask_color: None,
        calico_patch_color: None,
        tail_color: None,
        tail_stripes: None,
        eye_rim_color: None,
        squint_color: None,
        ear_outer_color: None,
        ear_tip_color: None,
        tail_fluffy: None,
    }
}

pub fn all_cats() -> Vec<Cat> {
    vec![
        {
            let mut c = base_cat("black", "黑猫", "🐈‍⬛", "#141414", "#dfb94b");
            c.eye_color_bottom = s("#d9b449");
            c.ear_inner_color = s("#211b1a");
            c.outline_color = s("#fcfbf6");
            c.leg_line_color = s("#655f57");
            c.pupil_color = s("#070808");
            c.eye_catchlight = Some(true);
            c.accent_color = s("#efc766");
            c
        },
        {
            let mut c = base_cat("cow", "奶牛猫", "🐈‍⬛", "#181818", "#97c857");
            c.pattern = s("tuxedo");
            c.belly_bib_color = s("#f6f5f0");
            c.forehead_bridge_color = s("#f6f5f0");
            c.paw_color = s("#f6f5f0");
            c.ear_inner_color = s("#392d2d");
            c.nose_color = s("#deb678");
            c.mouth_color = s("#8d806c");
            c.outline_color = s("#fdfcf7");
            c.eye_color_bottom = s("#91c054");
            c.pupil_color = s("#0c0c0d");
            c.eye_catchlight = Some(true);
            c.accent_color = s("#bbd878");
            c
        },
        {
            let mut c = base_cat("orange", "橘猫", "🐈", "#f1a45b", "#94c255");
            c.pattern = s("tabby");
            c.stripe_color = s("#cf732d");
            c.belly_bib_color = s("#fff1dc");
            c.forehead_bridge_color = s("#fff1dc");
            c.paw_color = s("#fff1dc");
            c.ear_inner_color = s("#f7b9a8");
            c.tail_tip_color = s("#cf732d");
            c.outline_color = s("#fcf3e3");
            c.leg_line_color = s("#bf783b");
            c.nose_color = s("#f19e6b");
            c.mouth_color = s("#94806b");
            c.blush_color = s("transparent");
            c.whisker_color = s("#fff0d8");
            c.eye_color_bottom = s("#8fc355");
            c.pupil_color = s("#121313");
            c.accent_color = s("#f1af57");
            c
        },
        {
            let mut c = base_cat("blue-gray", "蓝灰猫", "🐱", "#99a6b8", "#db7a2d");
            c.fur_secondary_color = s("#8894a3");
            c.belly_bib_color = s("#b5c0ce");
            c.paw_color = s("#c9d1dc");
            c.forehead_bridge_color = s("#c9d1dc");
            c.ear_inner_color = s("#d9b8bf");
            c.nose_color = s("#7c8793");
            c.mouth_color = s("#676f78");
            c.blush_color = s("transparent");
            c.whisker_color = s("#e2e8eb");
            c.outline_color = s("#fafaf7");
            c.leg_line_color = s("#7c8793");
            c.eye_color_bottom = s("#d6772d");
            c.pupil_color = s("#121313");
            c.accent_color = s("#a1c4e0");
            c
        },
        {
            let mut c = base_cat("white", "白猫", "🐱", "#f8f8f0", "#71b4e7");
            c.outline_color = s("#857667");
            c.leg_line_color = s("#b8ac9e");
            c.ear_inner_color = s("#f7bec2");
            c.nose_color = s("#e3ba9f");
            c.mouth_color = s("#9e8f7b");
            c.blush_color = s("#f7bec2");
            c.eye_color_bottom = s("#65ace1");
            c.pupil_color = s("#121312");
            c.accent_color = s("#9ed4ee");
            c
        },
        {
            let mut c = base_cat("calico", "三花猫", "🐈", "#f8f8f0", "#d8b246");
            c.pattern = s("calico");
            c.mask_color = s("#eb9c4f");
            c.calico_patch_color = s("#372e29");
            c.ear_inner_color = s("#f4bbb5");
            c.tail_color = s("#372e29");
            c.tail_tip_color = s("#eb9c4f");
            c.tail_stripes = Some(true);
            c.stripe_color = s("#372e29");
            c.outline_color = s("#8b7c6d");
            c.leg_line_color = s("#b5a693");
            c.nose_color = s("#efaf97");
            c.mouth_color = s("#987763");
            c.blush_color = s("#f4bbb5");
            c.whisker_color = s("#b7ac94");
            c.eye_color_bottom = s("#dbb347");
            c.pupil_color = s("#141414");
            c.eye_rim_color = s("transparent");
            c.squint_color = s("#756658");
            c.accent_color = s("#eb9c4f");
            c
        },
        {
            let mut c = base_cat("siamese", "暹罗猫", "🐱", "#f1e6d4", "#73b5e7");
            c.pattern = s("siamese");
            c.mask_color = s("#583d2f");
            c.ear_outer_color = s("#583d2f");
            c.ear_tip_color = s("#553829");
            c.ear_inner_color = s("#7a5c4c");
            c.tail_color = s("#583d2f");
            c.tail_tip_color = s("#583d2f");
            c.paw_color = s("#583d2f");
            c.nose_color = s("#35251d");
            c.mouth_color = s("#211f1c");
            c.outline_color = s("#8f7a67");
            c.leg_line_color = s("#9c856e");
            c.blush_color = s("#af6b63");
            c.whisker_color = s("#f9eedb");
            c.squint_color = s("#82c5e9");
            c.eye_color_bottom = s("#6bafe3");
            c.accent_color = s("#a4d1e8");
            c
        },
        {
            let mut c = base_cat("ragdoll", "布偶猫", "🐱", "#f5eee4", "#71b5e8");
            c.pattern = s("bicolor");
            c.belly_bib_color = s("#fcf9f4");
            c.mask_color = s("#795947");
            c.forehead_bridge_color = s("#fcf9f4");
            c.ear_outer_color = s("#795947");
            c.ear_tip_color = s("#785846");
            c.ear_inner_color = s("#a8806f");
            c.tail_color = s("#795947");
            c.tail_tip_color = s("#795947");
            c.tail_fluffy = Some(true);
            c.paw_color = s("#fcf9f4");
            c.nose_color = s("#cdb998");
            c.mouth_color = s("#88735b");
            c.outline_color = s("#8e7e6d");
            c.leg_line_color = s("#a5907b");
            c.blush_color = s("transparent");
            c.eye_color_bottom = s("#6bafe3");
            c.pupil_color = s("#161717");
            c.accent_color = s("#8ac6eb");
            c
        },
        {
            let mut c = base_cat("devon", "德文卷毛猫", "🐱", "#c5b7c1", "#e1b94d");
            c.fur_secondary_color = s("#c2b4c0");
            c.forehead_bridge_color = s("#e5dce2");
            c.ear_inner_color = s("#f2bcc6");
            c.nose_color = s("#d5a8b0");
            c.mouth_color = s("#85827d");
            c.paw_color = s("#e5dce2");
            c.outline_color = s("#fdfdfd");
            c.leg_line_color = s("#a59ca1");
            c.blush_color = s("#d09ba5");
            c.whisker_color = s("#f9f4f0");
            c.eye_color_bottom = s("#deb54d");
            c.eye_rim_color = s("transparent");
            c.pupil_color = s("#111111");
            c.accent_color = s("#dbc4dc");
            c
        },
        {
            let mut c = base_cat("silver-tabby", "美短银虎斑", "🐱", "#cdd3d8", "#94c356");
            c.pattern = s("tabby");
            c.belly_bib_color = s("#eaeded");
            c.forehead_bridge_color = s("#f2f4f4");
            c.stripe_color = s("#50555c");
            c.tail_tip_color = s("#50555c");
            c.ear_inner_color = s("#eebcc0");
            c.paw_color = s("#eaeded");
            c.outline_color = s("#fbfcfc");
            c.leg_line_color = s("#91989e");
            c.nose_color = s("#eeb593");
            c.mouth_color = s("#7c7e7f");
            c.blush_color = s("transparent");
            c.whisker_color = s("#fbfcfc");
            c.eye_color_bottom = s("#90c151");
            c.pupil_color = s("#131414");
            c.accent_color = s("#b9cf98");
            c
        },
        {
            let mut c = base_cat("brown-tabby", "狸花猫", "🐱", "#c19b6c", "#91c454");
            c.pattern = s("tabby");
            c.belly_bib_color = s("#e2ceb1");
            c.forehead_bridge_color = s("#f0e5d0");
            c.stripe_color = s("#694e37");
            c.tail_tip_color = s("#694e37");
            c.ear_inner_color = s("#e2ad98");
            c.paw_color = s("#f0e5d0");
            c.outline_color = s("#fefdf9");
            c.leg_line_color = s("#917150");
            c.nose_color = s("#ae895e");
            c.mouth_color = s("#7e6a55");
            c.blush_color = s("transparent");
            c.whisker_color = s("#fefdf9");
            c.eye_color_bottom = s("#92c054");
            c.pupil_color = s("#0f0f10");
            c.accent_color = s("#d5b180");
            c
        },
    ]
}

pub fn gif_cat(id: &str) -> Cat {
    let mapped = if id == "ink-cow" { "cow" } else { id };
    let cats = all_cats();
    cats.into_iter()
        .find(|c| c.id == mapped)
        .unwrap_or_else(|| all_cats().into_iter().next().unwrap())
}

pub fn get_cat(id: &str) -> Option<Cat> {
    all_cats().into_iter().find(|c| c.id == id)
}
