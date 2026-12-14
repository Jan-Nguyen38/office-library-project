'use client';

import { Avatar, Dropdown, message } from 'antd';
import type { MenuProps } from 'antd';
import { LogoutOutlined, UserOutlined } from '@ant-design/icons';
import type { IMe } from '@/types';

async function logout() {
  try {
    // Public and idempotent on the backend: clears both cookies even if the session already expired
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {
    message.error('Không thể kết nối máy chủ. Vui lòng thử lại.');
    return;
  }
  window.location.assign('/login');
}

export default function UserMenu({ user }: { user: IMe }) {
  const items: MenuProps['items'] = [
    { key: 'who', label: user.email, disabled: true },
    { type: 'divider' },
    { key: 'logout', label: 'Đăng xuất', icon: <LogoutOutlined />, onClick: logout },
  ];
  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
      <button type="button" className="user-menu" aria-label={`Tài khoản: ${user.name || user.email}`}>
        <Avatar
          size={28}
          icon={<UserOutlined />}
          // Google avatar hosts may refuse requests that carry a referrer
          src={user.avatarUrl ? <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" /> : undefined}
        />
        <span className="user-name">{user.name || user.email}</span>
      </button>
    </Dropdown>
  );
}
