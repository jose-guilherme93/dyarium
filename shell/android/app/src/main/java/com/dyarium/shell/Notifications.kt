package com.dyarium.shell

import android.app.Notification
import android.content.Context
import android.os.Build

/**
 * Notification.Builder com canal so onde ele existe: o construtor com channelId
 * e API 26+, e o app declara minSdk 24.
 */
@Suppress("DEPRECATION")
fun notificationBuilder(context: Context, channelId: String): Notification.Builder =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, channelId)
    } else {
        Notification.Builder(context)
    }
